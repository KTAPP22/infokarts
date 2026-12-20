"""Apex line protocol: dynamic grid headers + deltas, no synthetic observations."""
import asyncio, json, re, time, html
from html.parser import HTMLParser
from datetime import datetime, timezone
import websockets

class Grid(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True); self.rows={}; self.mapping={}; self.row=None; self.cell=None; self.buf=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='tr': self.row=a.get('data-id')
        if tag=='td':
            self.cell=a.get('data-id'); self.buf=[]
            if self.row=='r0' and a.get('data-type') and self.cell:
                self.mapping[a['data-type']]=self.cell.removeprefix('r0')
    def handle_data(self,data):
        if self.cell: self.buf.append(data)
    def handle_endtag(self,tag):
        if tag=='td' and self.cell:
            if self.row and self.row!='r0':
                self.rows.setdefault(self.row,{})[self.cell.removeprefix(self.row)]=''.join(self.buf).strip()
            self.cell=None
        if tag=='tr': self.row=None

def ms(value):
    m=re.fullmatch(r'(?:(\d+):)?(\d{1,3})[.,](\d{3})',html.unescape(value).strip())
    if not m: return None
    t=(int(m[1] or 0)*60+int(m[2]))*1000+int(m[3])
    return t if 10000<=t<=600000 else None

class Decoder:
    def __init__(self): self.mapping={}; self.rows={}; self.pending={}
    def feed(self,message):
        if isinstance(message,bytes): message=message.decode('utf-8','replace')
        output=[]
        for line in message.splitlines():
            parts=line.split('|',2)
            if len(parts)!=3: continue
            key,typ,val=parts
            if key=='init':
                self.rows.clear(); self.pending.clear()
            elif key=='grid':
                parser=Grid(); parser.feed(val)
                if parser.mapping: self.mapping=parser.mapping
                self.rows=parser.rows; self.pending.clear()
                for rid in self.rows:
                    row=self.read(rid)
                    if row: output.append(row)
            else:
                m=re.fullmatch(r'(r\d+)(c\d+)',key)
                if not m: continue
                rid,col=m.groups(); self.rows.setdefault(rid,{})[col]=val
                self.pending.setdefault(rid,set()).add(col)
                # Only pair lap count and last time; avoid stale cross-frame pair.
                needed={self.mapping.get('tlp'),self.mapping.get('llp')}
                if None not in needed and needed <= self.pending[rid]:
                    row=self.read(rid)
                    if row: output.append(row)
                    self.pending[rid].clear()
        return output
    def read(self,rid):
        if not all(k in self.mapping for k in ('no','tlp','llp')): return None
        row=self.rows[rid]
        def get(k): return html.unescape(row.get(self.mapping.get(k,''),'')).strip()
        kart=get('no'); count=get('tlp'); t=ms(get('llp'))
        if not re.fullmatch(r'\d{1,5}',kart) or not count.isdigit() or not t: return None
        return dict(kart=str(int(kart)),count=int(count),ms=t,driver=get('dr'),best=ms(get('blp')))

async def collect(circuit,db,status):
    cid=circuit['id']; delay=2
    while True:
        decoder=Decoder()
        try:
            status[cid].update(state='Conectando',error='')
            async with websockets.connect(f"wss://live-data.apex-timing.com:{circuit['port']}/",open_timeout=12,ping_interval=20,max_size=4_000_000) as ws:
                status[cid].update(state='Conectado · esperando datos',error=''); delay=2
                while True:
                    message=await asyncio.wait_for(ws.recv(),timeout=120)
                    status[cid]['last_message']=datetime.now(timezone.utc).isoformat()
                    for row in decoder.feed(message):
                        db.observe(cid,row); status[cid].update(state='Recibiendo datos',last_data=datetime.now(timezone.utc).isoformat())
        except asyncio.CancelledError: raise
        except Exception as e:
            status[cid].update(state='Sin conexión',error=f'{type(e).__name__}: {str(e)[:160]}')
            await asyncio.sleep(delay); delay=min(120,delay*2)
