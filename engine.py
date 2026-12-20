"""Ranking relativo al grupo; no diagnostica el estado mecánico."""
from statistics import median, mean, pstdev
from collections import defaultdict

def ranking(laps):
    groups=defaultdict(list)
    for lap in laps:
        if 10000 <= lap['ms'] <= 600000:
            groups[lap['kart']].append(lap)
    result=[]
    for kart, rows in groups.items():
        # Filter per session and driver (not across conditions).
        stints=defaultdict(list)
        for row in rows:
            stints[(row['session'], row.get('driver',''))].append(row)
        clean=[]
        for stint in stints.values():
            times=[r['ms'] for r in stint]; mid=median(times)
            # Keep raw laps; mark extreme slow laps only with evidence.
            clean.extend(r for r in stint if len(times)<5 or r['ms'] <= mid*1.08)
        a=sorted(r['ms'] for r in clean)
        drivers={r.get('driver') for r in clean if r.get('driver')}
        n=len(a)
        result.append(dict(kart=kart,laps=len(rows),valid=n,best=min(a),top5=round(mean(a[:5])),avg=round(mean(a)),spread=round(pstdev(a)),drivers=len(drivers),sessions=len({r['session'] for r in clean}),confidence='Insuficiente' if n<5 else 'Baja' if n<20 else 'Media' if n<50 or len(drivers)<2 else 'Alta',score=None))
    eligible=[r for r in result if r['valid']>=5]
    # Normalize using a fixed 2% pace band relative to fleet best.
    for r in eligible:
        if len(eligible)<2: continue
        def component(key):
            best=min(x[key] for x in eligible)
            band=max(100, min(x['top5'] for x in eligible)*.02)
            return max(0,100*(1-(r[key]-best)/band))
        r['score']=round(.4*component('top5')+.3*component('best')+.2*component('avg')+.1*component('spread'),1)
    for r in result:
        s=r['score']; r['status']='Sin datos comparables' if s is None else 'Cohete' if s>=95 else 'Rápido' if s>=85 else 'Medio' if s>=70 else 'Lento' if s>=50 else 'Muy lento'
    return sorted(result,key=lambda r:(r['score'] is None,-(r['score'] or 0),r['top5'],r['kart']))
