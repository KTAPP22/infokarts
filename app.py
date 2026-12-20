import asyncio, json, os, random, time, uuid
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from database import DB
from collector import collect
from engine import ranking

ROOT=Path(__file__).parent
CIRCUITS=json.loads((ROOT/'circuits.json').read_text())
DB_PATH=os.environ.get('KART_DB',str(ROOT/'data/kart.db'))
db=None
status={c['id']:dict(state='Sin iniciar',error='',last_message=None,last_data=None) for c in CIRCUITS}
demo={c['id']:dict(active=False,session='',lap=0) for c in CIRCUITS}
async def simulate():
    while True:
        for cid,s in demo.items():
            if s['active']:
                s['lap']+=1
                for k in range(1,25):
                    db.add_demo(cid,s['session'],str(k),s['lap'],round(58000+(k%7)*150+random.gauss(0,180)+(4000 if random.random()<.03 else 0)),f'Simulado {(k+s["lap"]//12)%12+1}')
        await asyncio.sleep(2)

@asynccontextmanager
async def lifespan(app):
    global db
    db=DB(DB_PATH)
    tasks=[asyncio.create_task(simulate())]
    if os.environ.get('COLLECTOR_ENABLED','1')=='1':
        tasks.extend(asyncio.create_task(collect(c,db,status)) for c in CIRCUITS)
    yield
    for t in tasks:t.cancel()
    await asyncio.gather(*tasks,return_exceptions=True)
    db.conn.close()

app=FastAPI(title='KART-ANALYTICS',lifespan=lifespan)
def validate(cid,source):
    if cid not in status or source not in ('real','demo'): raise HTTPException(400,'Circuito o fuente desconocida')
@app.get('/api/circuits')
async def circuits():
    return [dict(c,**status[c['id']],laps_24h=db.stats(c['id'])) for c in CIRCUITS]
@app.get('/api/dashboard')
async def dashboard(circuit:str='lucas',source:str='real',days:int=Query(7,ge=0,le=3650)):
    validate(circuit,source)
    laps=db.laps(circuit,source,days)
    if source=='real': timing=db.timing(circuit)
    else:
        latest={}
        for r in laps:
            latest[r['kart']]=dict(kart=r['kart'],count=r['lap'],ms=r['ms'],driver=r['driver'],best=min(r['ms'],latest.get(r['kart'],{}).get('best',r['ms'])))
        timing=list(latest.values())
    return dict(ranking=ranking(laps),timing=timing,laps=len(laps),history=list(reversed(laps[-250:])),simulation=demo[circuit]['active'],source=source)
@app.post('/api/simulation/{circuit}/{action}')
async def sim(circuit,action):
    validate(circuit,'demo')
    if action=='start' and not demo[circuit]['active']:
        demo[circuit].update(active=True,session=uuid.uuid4().hex,lap=0)
    elif action=='stop': demo[circuit]['active']=False
    elif action!='start': raise HTTPException(400,'Acción desconocida')
    return demo[circuit]
@app.get('/api/laps')
async def all_laps(circuit:str,source:str='real',days:int=7):
    validate(circuit,source); return db.laps(circuit,source,days)
@app.get('/')
def home(): return FileResponse(ROOT/'static/index.html')
app.mount('/static',StaticFiles(directory=ROOT/'static'),name='static')
