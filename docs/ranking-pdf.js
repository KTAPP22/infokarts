/* Exportación PDF local, sin dependencias ni servicios externos. */
(function(root){
  'use strict';
  const pageW=595.28,pageH=841.89,rowsPerPage=28;
  const cp1252={'€':128,'‚':130,'ƒ':131,'„':132,'…':133,'†':134,'‡':135,'ˆ':136,'‰':137,'Š':138,'‹':139,'Œ':140,'Ž':142,'‘':145,'’':146,'“':147,'”':148,'•':149,'–':150,'—':151,'˜':152,'™':153,'š':154,'›':155,'œ':156,'ž':158,'Ÿ':159};
  function pdfString(value){
    return '<'+Array.from(String(value??'—'),ch=>{
      const n=ch.codePointAt(0);
      return (cp1252[ch]??(n>=32&&n<=255?n:63)).toString(16).padStart(2,'0');
    }).join('')+'>';
  }
  const time=v=>v==null||!Number.isFinite(Number(v))?'—':(Number(v)/1000).toFixed(3);
  function makeRankingPdf({circuit,source,sort,ranking,generatedAt=new Date()}){
    const pages=Math.max(1,Math.ceil(ranking.length/rowsPerPage));
    const objects=[null,'<< /Type /Catalog /Pages 2 0 R >>','',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
    const kids=[];
    const stamp=new Intl.DateTimeFormat('es-ES',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Madrid'}).format(generatedAt);
    for(let page=0;page<pages;page++){
      const commands=[];
      const rect=(x,y,w,h,color)=>commands.push(color+' rg '+x+' '+(pageH-y-h).toFixed(2)+' '+w+' '+h+' re f');
      const text=(x,y,str,{size=10,bold=false,color='0.12 0.12 0.12'}={})=>commands.push('BT /'+(bold?'F2':'F1')+' '+size+' Tf '+color+' rg 1 0 0 1 '+x+' '+(pageH-y).toFixed(2)+' Tm '+pdfString(str)+' Tj ET');
      rect(0,0,pageW,88,'0.08 0.08 0.08');
      rect(0,88,pageW,4,'0.89 0.15 0.21');
      text(32,32,'KART-ANALYTICS',{size:21,bold:true,color:'1 1 1'});
      text(32,56,'Clasificación de karts',{size:13,bold:true,color:'1 1 1'});
      text(32,76,circuit,{size:11,color:'0.92 0.92 0.92'});
      const simulation=source==='demo';
      text(32,113,simulation?'SIMULACIÓN — DATOS FICTICIOS':'Fuente: Apex Timing · vueltas reales registradas',{size:10,bold:true,color:simulation?'0.7 0.12 0.16':'0.12 0.12 0.12'});
      text(32,130,'Orden: '+(sort==='avgAll'?'Mejor media general':'Mejor vuelta')+'  |  Karts: '+ranking.length+'  |  '+stamp,{size:10});
      const cols=[38,78,135,237,326,422,503];
      const labels=['Pos.','Kart','Estado','Mejor (s)','Media (s)','Vueltas*','Puntos'];
      rect(32,145,pageW-64,24,'0.15 0.15 0.15');
      labels.forEach((v,i)=>text(cols[i],161,v,{size:9,bold:true,color:'1 1 1'}));
      ranking.slice(page*rowsPerPage,(page+1)*rowsPerPage).forEach((r,i)=>{
        const y=169+i*21;
        if(i%2===0)rect(32,y,pageW-64,21,'0.95 0.95 0.95');
        const statusColors={'Cohete':'0.38 0.2 0.64','Rápido':'0.08 0.39 0.2','Medio':'0.48 0.32 0.04','Lento':'0.66 0.10 0.14','Muy lento':'0.66 0.10 0.14'};
        const values=[page*rowsPerPage+i+1,'#'+r.kart,r.status,time(r.best),time(r.avgAll),r.valid+'/'+r.laps,r.score??'—'];
        values.forEach((value,j)=>text(cols[j],y+14,value,{size:10,bold:j===0||j===1||j===3||j===4,color:j===2?(statusColors[r.status]||'0.12 0.12 0.12'):'0.12 0.12 0.12'}));
      });
      if(!ranking.length)text(38,190,'No hay vueltas registradas.');
      rect(32,775,pageW-64,1,'0.84 0.84 0.84');
      text(32,790,'* Vueltas válidas / totales. Media de todas las vueltas registradas.',{size:9});
      text(32,805,'Clasificación orientativa: influyen piloto, peso, pista y mantenimiento.',{size:9});
      text(32,821,'KART-ANALYTICS',{size:9,bold:true});
      text(490,821,'Página '+(page+1)+' de '+pages,{size:9});
      const stream=commands.join('\n')+'\n';
      const pageId=objects.length,streamId=pageId+1;
      kids.push(pageId+' 0 R');
      objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+pageW+' '+pageH+'] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+streamId+' 0 R >>');
      objects.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
    }
    objects[2]='<< /Type /Pages /Count '+pages+' /Kids ['+kids.join(' ')+'] >>';
    let doc='%PDF-1.4\n',offsets=[0];
    for(let i=1;i<objects.length;i++){offsets.push(doc.length);doc+=i+' 0 obj\n'+objects[i]+'\nendobj\n'}
    const xref=doc.length;
    doc+='xref\n0 '+objects.length+'\n0000000000 65535 f \n';
    for(let i=1;i<objects.length;i++)doc+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';
    doc+='trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
    return new Blob([doc],{type:'application/pdf'});
  }
  root.makeRankingPdf=makeRankingPdf;
})(globalThis);
