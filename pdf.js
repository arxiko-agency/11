'use strict';
// Minimal dependency-free PDF writer (A4, standard Helvetica/Times fonts, Flate-compressed). Text outside Latin-1 becomes "?".
const zlib=require('node:zlib');
const HW=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const C={deep:[18,59,44],lime:[205,245,90],ink:[16,36,26],mut:[98,119,107],sage:[221,230,217],bg:[244,241,232],em:[30,107,74],white:[234,243,230],line:[227,230,218],card:[255,253,248]};
const clean=s=>String(s??'').replace(/[\r\n\t]+/g,' ').replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/[\u2013\u2014]/g,'-').replace(/\u2026/g,'...').replace(/\u20b9/g,'INR ').replace(/[^\x20-\x7E\xA0-\xFF]/g,'?');
const cw=(ch,bold)=>{const c=ch.charCodeAt(0);return((c>=32&&c<=126)?HW[c-32]:556)*(bold?1.06:1)};
const tw=(s,size,bold)=>{let w=0;for(const ch of s)w+=cw(ch,bold);return w*size/1000};
function wrap(s,max,size,bold){s=clean(s);if(!s)return[''];const out=[];let line='';for(const word of s.split(' ')){let w=word;
  while(tw(w,size,bold)>max){let i=w.length;while(i>1&&tw(w.slice(0,i),size,bold)>max)i--;if(line){out.push(line);line=''}out.push(w.slice(0,i));w=w.slice(i)}
  const t=line?line+' '+w:w;if(tw(t,size,bold)<=max)line=t;else{out.push(line);line=w}}out.push(line);return out}
const col=c=>c.map(x=>(x/255).toFixed(3)).join(' ');
const esc=s=>s.replace(/[\\()]/g,m=>'\\'+m);
class Doc{
 constructor(title,sub){this.title=clean(title);this.sub=clean(sub);this.W=595.28;this.H=841.89;this.m=42;this.pages=[];this.page()}
 page(){const first=!this.pages.length,ops=[];this.pages.push(ops);this.ops=ops;
  if(first){this.rect(0,this.H-70,this.W,70,C.deep);this.t(this.m,this.H-44,'DailyFlow',22,{f:3,c:C.lime});this.t(this.W-this.m,this.H-42,'Personal report',9,{c:C.white,align:'r'});
   this.t(this.m,this.H-104,this.title,22,{f:3,c:C.ink});this.t(this.m,this.H-122,this.sub,9.5,{c:C.mut});this.y=this.H-146}
  else{this.rect(0,this.H-30,this.W,30,C.deep);this.t(this.m,this.H-20,'DailyFlow',11,{f:3,c:C.lime});this.t(this.W-this.m,this.H-19,this.title,8.5,{c:C.white,align:'r'});this.y=this.H-56}}
 rect(x,y,w,h,c){this.ops.push(`${col(c)} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`)}
 t(x,y,s,size,o={}){s=clean(s);const f=o.f||(o.bold?2:1);if(o.align==='r')x-=tw(s,size,f===2);else if(o.align==='c')x-=tw(s,size,f===2)/2;
  this.ops.push(`BT ${col(o.c||C.ink)} rg /F${f} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${esc(s)}) Tj ET`)}
 ensure(h){if(this.y-h<54)this.page()}
 gap(n){this.y-=n}
 h2(s){this.ensure(40);this.gap(10);this.t(this.m,this.y,s,13,{f:3});this.y-=6;this.rect(this.m,this.y,this.W-2*this.m,1.2,C.lime);this.y-=14}
 para(s,size=9.5,c=C.mut){for(const l of wrap(s,this.W-2*this.m,size)){this.ensure(16);this.t(this.m,this.y-9,l,size,{c});this.y-=13}this.y-=3}
 kpis(items){const w=this.W-2*this.m,n=Math.min(4,items.length),cwid=(w-(n-1)*8)/n;
  for(let i=0;i<items.length;i+=n){this.ensure(54);const row=items.slice(i,i+n);row.forEach((it,j)=>{const x=this.m+j*(cwid+8);this.rect(x,this.y-44,cwid,44,C.sage);
    this.t(x+9,this.y-15,it[0],7.5,{c:C.mut});const v=wrap(it[1],cwid-14,14,true)[0];this.t(x+9,this.y-34,v,14,{f:3});if(it[2])this.t(x+cwid-8,this.y-34,it[2],7.5,{c:C.em,align:'r'})});this.y-=52}}
 bars(items,fmt=v=>String(v)){const w=this.W-2*this.m,lab=110,max=Math.max(...items.map(i=>i.value),1e-9);for(const it of items){this.ensure(18);
   this.t(this.m,this.y-8,it.label,8.5);const bw=w-lab-70;this.rect(this.m+lab,this.y-10,bw,9,C.sage);if(it.value>0)this.rect(this.m+lab,this.y-10,Math.max(2,bw*it.value/max),9,C.em);this.t(this.m+lab+bw+8,this.y-8,fmt(it.value),8.5,{c:C.mut});this.y-=16}this.y-=6}
 table(cols,rows,{size=8.5}={}){const w=this.W-2*this.m,tot=cols.reduce((a,c)=>a+c.w,0),pad=4,lead=size+3;cols=cols.map(c=>({...c,px:w*c.w/tot}));
  const head=()=>{this.ensure(24);this.rect(this.m,this.y-18,w,18,C.deep);let x=this.m;cols.forEach(c=>{this.t(c.align==='r'?x+c.px-pad:x+pad,this.y-12.5,c.h,size,{bold:true,c:C.white,align:c.align==='r'?'r':'l'});x+=c.px});this.y-=18};
  if(!rows.length){this.para('Nothing to show yet.');return}head();let z=0;
  for(const r of rows){const cells=r.map((v,i)=>wrap(v,cols[i].px-2*pad,size,false)),h=Math.max(...cells.map(c=>c.length))*lead+2*pad-2;
   if(this.y-h<54){this.page();head()}if(z++%2)this.rect(this.m,this.y-h,w,h,C.bg);let x=this.m;
   cells.forEach((lines,i)=>{lines.forEach((l,j)=>this.t(cols[i].align==='r'?x+cols[i].px-pad:x+pad,this.y-pad-size+1-j*lead,l,size,{align:cols[i].align==='r'?'r':'l'}));x+=cols[i].px});this.y-=h}
  this.rect(this.m,this.y,w,.6,C.line);this.y-=8}
 output(){const n=this.pages.length,when=new Date().toISOString().slice(0,10);
  this.pages.forEach((ops,i)=>{this.ops=ops;this.rect(this.m,36,this.W-2*this.m,.6,C.line);this.t(this.m,24,'DailyFlow  |  generated '+when+'  |  confidential, for your use only',7.5,{c:C.mut});this.t(this.W-this.m,24,`Page ${i+1} of ${n}`,7.5,{c:C.mut,align:'r'})});
  const objs=[];const add=s=>{objs.push(s);return objs.length};
  add('<< /Type /Catalog /Pages 2 0 R >>');add('PAGES');
  for(const [n_,b] of [['Helvetica',0],['Helvetica-Bold',0],['Times-Bold',0]])add(`<< /Type /Font /Subtype /Type1 /BaseFont /${n_} /Encoding /WinAnsiEncoding >>`);
  const kids=[];for(const ops of this.pages){const data=zlib.deflateSync(Buffer.from(ops.join('\n'),'latin1'));const c=add({stream:data});
   kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.W} ${this.H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${c} 0 R >>`))}
  objs[1]=`<< /Type /Pages /Count ${n} /Kids [${kids.map(k=>k+' 0 R').join(' ')}] >>`;const info=add(`<< /Title (${esc(this.title)}) /Producer (DailyFlow) /Creator (DailyFlow) >>`);
  const parts=[Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n','latin1')],off=[];let pos=parts[0].length;
  objs.forEach((o,i)=>{off.push(pos);const b=o.stream?Buffer.concat([Buffer.from(`${i+1} 0 obj\n<< /Length ${o.stream.length} /Filter /FlateDecode >>\nstream\n`),o.stream,Buffer.from('\nendstream\nendobj\n')]):Buffer.from(`${i+1} 0 obj\n${o}\nendobj\n`,'latin1');parts.push(b);pos+=b.length});
  let x=`xref\n0 ${objs.length+1}\n0000000000 65535 f \n`+off.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
  x+=`trailer\n<< /Size ${objs.length+1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${pos}\n%%EOF`;parts.push(Buffer.from(x));return Buffer.concat(parts)}
}
module.exports={Doc,C,clean};
