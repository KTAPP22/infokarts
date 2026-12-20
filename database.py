import sqlite3, time, uuid
from pathlib import Path
from datetime import datetime, timezone

class DB:
    def __init__(self,path):
        Path(path).parent.mkdir(parents=True,exist_ok=True)
        self.conn=sqlite3.connect(path)
        self.conn.row_factory=sqlite3.Row
        self.conn.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS laps(circuit TEXT, source TEXT, session TEXT, kart TEXT, lap INTEGER, ms INTEGER, driver TEXT, ts REAL, PRIMARY KEY(circuit,source,session,kart,lap));
        CREATE INDEX IF NOT EXISTS laps_lookup ON laps(circuit,source,ts);
        CREATE TABLE IF NOT EXISTS cursor(circuit TEXT,kart TEXT,count INTEGER,session TEXT,ms INTEGER,driver TEXT,best INTEGER,ts REAL,PRIMARY KEY(circuit,kart));
        """)
    def observe(self,cid,r):
        old=self.conn.execute('SELECT * FROM cursor WHERE circuit=? AND kart=?',(cid,r['kart'])).fetchone()
        session=old['session'] if old else uuid.uuid4().hex
        reset=old and r['count']<old['count']
        if reset: session=uuid.uuid4().hex
        with self.conn:
            # First sighting is a baseline. No historical laps invented. Count jumps retain only last observed lap.
            if old and not reset and r['count']>old['count']:
                self.conn.execute('INSERT OR IGNORE INTO laps VALUES(?,?,?,?,?,?,?,?)',(cid,'real',session,r['kart'],r['count'],r['ms'],r['driver'],time.time()))
            self.conn.execute('INSERT OR REPLACE INTO cursor VALUES(?,?,?,?,?,?,?,?)',(cid,r['kart'],r['count'],session,r['ms'],r['driver'],r['best'],time.time()))
    def laps(self,cid,source,days):
        cutoff=time.time()-days*86400 if days else 0
        return [dict(x) for x in self.conn.execute('SELECT * FROM laps WHERE circuit=? AND source=? AND ts>=? ORDER BY ts',(cid,source,cutoff))]
    def timing(self,cid):
        return [dict(x) for x in self.conn.execute('SELECT * FROM cursor WHERE circuit=? AND ts>? ORDER BY best',(cid,time.time()-180))]
    def add_demo(self,cid,session,kart,lap,ms,driver):
        with self.conn:
            self.conn.execute('INSERT OR IGNORE INTO laps VALUES(?,?,?,?,?,?,?,?)',(cid,'demo',session,kart,lap,ms,driver,time.time()))
    def stats(self,cid):
        return self.conn.execute("SELECT COUNT(*) FROM laps WHERE circuit=? AND source='real' AND ts>=?",(cid,time.time()-86400)).fetchone()[0]
