'use strict';
// Static browser version. No remote storage, no fabricated real laps.
const CIRCUITS=[
{id:'lucas',name:'Kartódromo Lucas Guerrero',province:'Valencia',url:'https://live.apex-timing.com/kartodromo-lucas-guerrero/',port:9953},
{id:'campillos',name:'Kart Center Campillos',province:'Málaga',url:'https://www.apex-timing.com/live-timing/kartcenter-campillos/',port:9373},
{id:'vendrell',name:'Karting Vendrell',province:'Tarragona',url:'https://live.apex-timing.com/karting-vendrell/',port:10763},
{id:'zuera',name:'Circuito Internacional de Zuera',province:'Zaragoza',url:'https://live.apex-timing.com/circuito-internacional-zuera/',port:6943},
{id:'ariza',name:'Ariza Racing Circuit',url:'https://www.apex-timing.com/live-timing/ariza-racing-circuit/index.html',port:8970},
{id:'henakart',name:'Henakart',url:'https://www.apex-timing.com/live-timing/HENAKART/index.html',port:9980}];
const now=()=>Date.now()/1000;
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const status=Object.fromEntries(CIRCUITS.map(c=>[c.id,{state:'Captura detenida',error:'',last_message:null,last_data:null,sessionStatus:'Sin señal de tanda'}]));
const demo=Object.fromEntries(CIRCUITS.map(c=>[c.id,{active:false,session:'',lap:0}]));
const connections=new Map();
let collection=null;
let captureTransition=Promise.resolve();
let storageError='';
const dbPromise=new Promise((resolve,reject)=>{
  const req=indexedDB.open('kart-analytics-pages-v1',1);
  req.onupgradeneeded=()=>{
    const db=req.result;
    const laps=db.createObjectStore('laps',{keyPath:['circuit','source','session','kart','lap']});
    laps.createIndex('byPeriod',['circuit','source','ts']);
    db.createObjectStore('cursor',{keyPath:['circuit','kart']});
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error||Error('No se pudo abrir la base local'));
});
dbPromise.catch(e=>{storageError='Almacenamiento no disponible: '+e.message});
function request(req){return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
function done(tx){return new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('Transacción cancelada'));tx.onerror=()=>reject(tx.error)})}
async function lapsFor(circuit,source,days){
  const db=await dbPromise;const cutoff=days?now()-days*86400:0;
  const range=IDBKeyRange.bound([circuit,source,cutoff],[circuit,source,Number.MAX_SAFE_INTEGER]);
  return request(db.transaction('laps').objectStore('laps').index('byPeriod').getAll(range));
}
async function countFor(circuit,source,days){
  const db=await dbPromise;const range=IDBKeyRange.bound([circuit,source,now()-days*86400],[circuit,source,Number.MAX_SAFE_INTEGER]);
  return request(db.transaction('laps').objectStore('laps').index('byPeriod').count(range));
}
// Each lap is committed independently; session boundaries never delete earlier laps.
async function observe(circuit,r,baseline=false){
 const db=await dbPromise;
 const tx=db.transaction(['cursor','laps'],'readwrite'),finished=done(tx),cursors=tx.objectStore('cursor'),laps=tx.objectStore('laps');
 const previous=await request(cursors.get([circuit,r.kart]));
 const reset=!!previous&&r.count<previous.count;
 const fresh=!!r.epoch&&r.epoch!==previous?.epoch;
 // An unchanged row just after a flag is still the previous snapshot, not a new lap.
 if(fresh&&previous&&r.count!==0&&r.count===previous.count&&r.ms===previous.ms){await finished;return}
 const epoch=r.epoch||(!reset?previous?.epoch:null)||null;
 const session=fresh?r.epoch:!previous||reset?uid():previous.session;
 const valid=Number.isFinite(r.ms)&&r.count>0;
 const newFirst=(fresh||reset)&&r.count===1&&(!baseline||fresh);
 const advanced=previous&&!fresh&&!reset&&!baseline&&r.count>previous.count;
 if(valid&&(advanced||newFirst)){
  laps.put({circuit,source:'real',session,kart:r.kart,lap:r.count,ms:r.ms,driver:r.driver,ts:now()});
 }
 cursors.put({...r,circuit,session,epoch,ts:now()});
 await finished;
}
async function clearLocalData(circuit,source){
 if(!CIRCUITS.some(c=>c.id===circuit)||!['real','demo'].includes(source))throw Error('Selección no válida');
 if(source==='real'&&captureActive(circuit))await selectCapture(null);
 if(source==='demo')await stopDemoCapture(circuit);
 const db=await dbPromise,stores=source==='real'?['laps','cursor']:['laps'];
 const tx=db.transaction(stores,'readwrite'),finished=done(tx);
 const del=req=>{req.onsuccess=()=>{const cursor=req.result;if(cursor){cursor.delete();cursor.continue()}}};
 del(tx.objectStore('laps').index('byPeriod').openCursor(IDBKeyRange.bound([circuit,source,0],[circuit,source,Number.MAX_SAFE_INTEGER])));
 if(source==='real')del(tx.objectStore('cursor').openCursor(IDBKeyRange.bound([circuit],[circuit,[]])));
 await finished;
 if(source==='real')Object.assign(status[circuit],{state:'Captura detenida · datos borrados',sessionStatus:'Sin señal de tanda',last_message:null,last_data:null,error:''});
}
async function realTiming(circuit){
  const db=await dbPromise;const all=await request(db.transaction('cursor').objectStore('cursor').getAll());
  return all.filter(x=>x.circuit===circuit&&x.ts>now()-180)
}
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function median(a){let x=[...a].sort((a,b)=>a-b),i=Math.floor(x.length/2);return x.length%2?x[i]:(x[i-1]+x[i])/2}
function rank(rows){
  const groups=new Map();
  for(const r of rows){if(!Number.isFinite(r.ms)||r.ms<10000||r.ms>600000)continue;(groups.get(r.kart)||groups.set(r.kart,[]).get(r.kart)).push(r)}
  const out=[];
  for(const [kart,all] of groups){
    const stints=new Map();
    for(const r of all){const key=JSON.stringify([r.session,r.driver||'']);(stints.get(key)||stints.set(key,[]).get(key)).push(r)}
    const clean=[];
    for(const group of stints.values()){let mid=median(group.map(x=>x.ms));clean.push(...group.filter(x=>group.length<5||x.ms<=mid*1.08))}
    if(!clean.length)continue;
    const times=clean.map(x=>x.ms).sort((a,b)=>a-b);const n=times.length,m=mean(times),drivers=new Set(clean.map(x=>x.driver).filter(Boolean)).size;
    out.push({kart,laps:all.length,valid:n,best:times[0],top5:Math.round(mean(times.slice(0,5))),avg:Math.round(m),avgAll:Math.round(mean(all.map(x=>x.ms))),spread:Math.round(Math.sqrt(mean(times.map(x=>(x-m)**2)))),drivers,sessions:new Set(clean.map(x=>x.session)).size,confidence:n<5?'Insuficiente':n<20?'Baja':n<50||drivers<2?'Media':'Alta',score:null});
  }
  const eligible=out.filter(x=>x.valid>=5);
  if(eligible.length>=2){
    const band=Math.max(100,Math.min(...eligible.map(x=>x.top5))*.02);
    const mins=Object.fromEntries(['top5','best','avg','spread'].map(k=>[k,Math.min(...eligible.map(x=>x[k]))]));
    for(const x of eligible){const component=k=>Math.max(0,100*(1-(x[k]-mins[k])/band));x.score=Math.round((.4*component('top5')+.3*component('best')+.2*component('avg')+.1*component('spread'))*10)/10}
  }
  for(const x of out)x.status=x.score==null?'Sin datos comparables':x.score>=95?'Cohete':x.score>=85?'Rápido':x.score>=70?'Medio':x.score>=50?'Lento':'Muy lento';
  return out.sort((a,b)=>(a.score===null)-(b.score===null)||(b.score??0)-(a.score??0)||a.top5-b.top5||a.kart.localeCompare(b.kart));
}
function lapMs(s){let m=String(s).trim().match(/^(?:(\d+):)?(\d{1,3})[.,](\d{3})$/);if(!m)return null;let t=(Number(m[1]||0)*60+Number(m[2]))*1000+Number(m[3]);return t>=10000&&t<=600000?t:null}
class Decoder{
 constructor(){this.mapping={};this.rows=new Map();this.pending=new Map();this.phase='unknown';this.epoch=null}
 begin(){this.phase='running';this.epoch=uid();this.pending.clear()}
 signal(key,style,value){
  if(key==='init'){
   if(style==='n'){this.phase='waiting'}
   else if(this.phase==='waiting'||this.phase==='finished')this.begin();
  }
  if(key==='light'){
   const tokens=style.toLowerCase().split(/\\s+/);
   if(tokens.includes('lf')||tokens.includes('chequered')||tokens.includes('checkered'))this.phase='finished';
   else if(tokens.includes('lg')||tokens.includes('green')){if(this.phase==='finished'||this.phase==='waiting')this.begin();else this.phase='running'}
  }
 }
 sessionLabel(){return ({finished:'Bandera de cuadros · tanda finalizada',running:'Tanda en curso',waiting:'Esperando nueva tanda',unknown:'Sin señal de tanda'})[this.phase]}

 read(id){const m=this.mapping,r=this.rows.get(id);if(!r||!m.no||!m.tlp||!m.llp)return null;
  const get=k=>String(r[m[k]]||'').trim();const kart=get('no'),count=get('tlp'),ms=lapMs(get('llp'));
  if(!/^\d{1,5}$/.test(kart)||!/^\d+$/.test(count)||(Number(count)>0&&!ms))return null;
  return {kart:String(Number(kart)),count:Number(count),ms,driver:get('dr'),best:lapMs(get('blp')),epoch:this.epoch}}
 feed(message){let output=[];
  for(const line of String(message).split(/\r?\n/)){
   let match=line.match(/^([^|]+)(?:\|([^|]*)(?:\|(.*))?)?$/);if(!match)continue;
   const [,key,style='',value='']=match;
   this.signal(key,style,value);
   if(key==='init'){this.rows.clear();this.pending.clear();this.mapping={};continue}
   if(key==='grid'){
    const parsed=new DOMParser().parseFromString('<table>'+value+'</table>','text/html');
    let mapping={};const head=parsed.querySelector('tr[data-id="r0"]');
    if(head)for(const cell of head.querySelectorAll('td[data-id][data-type]'))mapping[cell.dataset.type]=cell.dataset.id.replace(/^r0/,'');
    if(Object.keys(mapping).length)this.mapping=mapping;
    this.rows.clear();this.pending.clear();
    for(const row of parsed.querySelectorAll('tr[data-id]')){
     const id=row.dataset.id;if(id==='r0')continue;let cols={};
     for(const cell of row.querySelectorAll('td[data-id]'))cols[cell.dataset.id.startsWith(id)?cell.dataset.id.slice(id.length):cell.dataset.id]=cell.textContent.trim();
     this.rows.set(id,cols);const r=this.read(id);if(r)output.push(r);
    }
    continue;
   }
   const cell=key.match(/^(r\d+)(c\d+)$/);if(!cell)continue;
   const [,id,col]=cell;const row=this.rows.get(id)||{};row[col]=value;this.rows.set(id,row);
   const p=this.pending.get(id)||new Set();p.add(col);this.pending.set(id,p);
   if(this.mapping.tlp&&this.mapping.llp&&p.has(this.mapping.tlp)&&p.has(this.mapping.llp)){
    const r=this.read(id);if(r)output.push(r);p.clear();
   }
  }return output;
 }
}
function captureActive(circuit){return collection===circuit}
function connect(c,delay=2000){
 if(!captureActive(c.id))return;
 const conn={ws:null,retry:null,timeout:null,queue:Promise.resolve()};connections.set(c.id,conn);
 const current=()=>captureActive(c.id)&&connections.get(c.id)===conn;
 const retry=()=>{if(current())connect(c,Math.min(delay*2,120000))};
 status[c.id].state='Conectando';status[c.id].error='';status[c.id].sessionStatus='Sin señal de tanda';
 const decoder=new Decoder(),seen=new Set();
 let ws;
 try{ws=new WebSocket('wss://live-data.apex-timing.com:'+c.port+'/');conn.ws=ws}
 catch(e){status[c.id].state='Sin conexión';status[c.id].error=e.message;conn.retry=setTimeout(retry,delay);return}
 ws.onopen=()=>{if(!current())return;clearTimeout(conn.timeout);status[c.id].state='Conectado · esperando datos';status[c.id].error='';delay=2000;try{ws.send('init')}catch{}};
 ws.onmessage=e=>{
  if(!current())return;
  status[c.id].last_message=new Date().toISOString();
  // Aceptar solo mensajes recibidos mientras este circuito está activo.
  // Los ya aceptados se guardan aunque se pulse Detener.
  conn.queue=conn.queue.then(async()=>{
    const value=typeof e.data==='string'?e.data:await e.data.text();
    const rows=decoder.feed(value);
    if(current())status[c.id].sessionStatus=decoder.sessionLabel();
    for(const row of rows){
      await observe(c.id,row,!seen.has(row.kart));seen.add(row.kart);
      if(current()){status[c.id].state='Recibiendo datos';status[c.id].last_data=new Date().toISOString()}
    }
  }).catch(err=>{storageError='Error de captura: '+err.message;if(current())status[c.id].error=storageError});
 };
 ws.onerror=()=>{if(current())status[c.id].error='El navegador no pudo conectar con Apex Timing'};
 ws.onclose=e=>{clearTimeout(conn.timeout);if(!current())return;
  status[c.id].state='Sin conexión';status[c.id].error='Conexión cerrada ('+e.code+'). Reintentando…';
  // No sustituir la cola anterior mientras todavía tenga vueltas pendientes.
  conn.queue.then(()=>{if(current())conn.retry=setTimeout(retry,delay)});
 };
 conn.timeout=setTimeout(()=>{if(current()&&ws.readyState===WebSocket.CONNECTING)ws.close()},15000);
}
async function stopSelectedCapture(){
 const previous=collection;collection=null;
 const pending=[];
 for(const [id,conn] of connections){
  clearTimeout(conn.retry);clearTimeout(conn.timeout);
  const ws=conn.ws;
  if(ws){ws.onmessage=null;ws.onopen=null;ws.onerror=null;ws.onclose=null;try{ws.close()}catch{}}
  status[id].state='Captura detenida';status[id].error='';
  pending.push(conn.queue);
 }
 connections.clear();
 await Promise.all(pending); // Cada escritura espera la confirmación de IndexedDB.
 if(storageError)throw Error(storageError);
 if(previous)status[previous].state='Captura detenida · datos guardados';
 return previous;
}
function selectCapture(circuit){
 const next=circuit===null?null:CIRCUITS.find(c=>c.id===circuit);
 if(circuit!==null&&!next)return Promise.reject(Error('Circuito no válido'));
 const operation=captureTransition.then(async()=>{
  if(collection===circuit)return;
  await stopSelectedCapture();
  if(next){
    await dbPromise;
    collection=next.id;
    connect(next);
  }
 });
 captureTransition=operation.catch(()=>{});
 return operation;
}
function requestPersistentStorage(){
 try{navigator.storage?.persist?.().catch(()=>{});}catch{}
}
let simBusy=false,simPending=Promise.resolve();
function generateDemo(){
 if(simBusy)return simPending;simBusy=true;
 simPending=(async()=>{try{
  if(!Object.values(demo).some(s=>s.active))return;
  const db=await dbPromise;const tx=db.transaction('laps','readwrite'),finished=done(tx),store=tx.objectStore('laps');
  for(const c of CIRCUITS){const s=demo[c.id];if(!s.active)continue;s.lap++;
   for(let k=1;k<=24;k++){
    const ms=Math.round(58000+(k%7)*150+(Math.random()+Math.random()+Math.random()-1.5)*400+(Math.random()<.03?4000:0));
    store.put({circuit:c.id,source:'demo',session:s.session,kart:String(k),lap:s.lap,ms,driver:'Simulado '+((k+Math.floor(s.lap/12))%12+1),ts:now()});
   }
  }await finished;
 }catch(e){storageError='Error de guardado: '+e.message;for(const s of Object.values(demo))s.active=false}finally{simBusy=false}})();
 return simPending;
}
async function stopDemoCapture(circuit){
 if(demo[circuit])demo[circuit].active=false;
 await simPending;
 if(storageError)throw Error(storageError);
}
setInterval(generateDemo,2000);
function reply(value,ok=true){return {ok,json:async()=>value}}
async function localFetch(url,opts={}){
 if(storageError)throw Error(storageError);
 const u=new URL(url,location.href),p=u.searchParams,path=u.pathname;
 if(path==='/api/circuits'){return reply(await Promise.all(CIRCUITS.map(async c=>({...c,...status[c.id],laps_24h:await countFor(c.id,'real',1)}))))}
 const circuit=p.get('circuit')||'lucas',source=p.get('source')||'real',days=Number(p.get('days')||7);
 if(path==='/api/dashboard'){
  const laps=await lapsFor(circuit,source,days);let timing;
  if(source==='real')timing=await realTiming(circuit);else{let latest=new Map();for(const r of laps){let prev=latest.get(r.kart);latest.set(r.kart,{kart:r.kart,driver:r.driver,count:r.lap,ms:r.ms,best:Math.min(r.ms,prev?.best??r.ms)})}timing=[...latest.values()]}
  return reply({ranking:rank(laps),timing,laps:laps.length,history:laps.slice(-250).reverse(),simulation:demo[circuit].active,source});
 }
 const m=path.match(/^\/api\/simulation\/([^/]+)\/(start|stop)$/);
 if(m&&demo[m[1]]&&opts.method==='POST'){
  const s=demo[m[1]];if(m[2]==='start'&&!s.active){for(const id of Object.keys(demo))if(id!==m[1])await stopDemoCapture(id);Object.assign(s,{active:true,session:uid(),lap:0});await generateDemo()}else if(m[2]==='stop')await stopDemoCapture(m[1]);
  return reply(s)
 }return reply({},false);
}
async function exportLaps(circuit,source,days){
 const laps=await lapsFor(circuit,source,days);const blob=new Blob([JSON.stringify(laps,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='vueltas-'+circuit+'-'+source+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
