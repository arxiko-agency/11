'use strict';
// Server-side replica of the app's analytics, time-zone aware. Pure functions over one user's data.
const validTz=tz=>{try{new Intl.DateTimeFormat('en-US',{timeZone:tz});return true}catch{return false}};
const fmtDay=(date,tz)=>new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
function local(date,tz){const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',hour:'2-digit',minute:'2-digit',weekday:'short'}).formatToParts(date).map(x=>[x.type,x.value]));
 return{key:fmtDay(date,tz),hm:`${p.hour}:${p.minute}`,min:(+p.hour)*60+(+p.minute)}}
const addDays=(k,n)=>{const d=new Date(k+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const done=(h,k)=>!!(h.log&&h.log[k]);
const pct=(d,k)=>d.habits.length?d.habits.filter(h=>done(h,k)).length/d.habits.length:null;
const tasksOn=(d,k)=>d.tasks.filter(t=>t.rec||t.date===k);
const taskDone=(t,k)=>!!(t.done&&t.done[k]);
const rDone=(r,k)=>r.steps&&r.steps.length?((r.log&&r.log[k])||[]).length/r.steps.length:0;
const prog=g=>g.target>0?Math.min(g.current/g.target,1):0;
function streaks(d,today){let f=null;d.habits.forEach(h=>Object.keys(h.log||{}).forEach(k=>{if(!f||k<f)f=k}));if(!f)return[0,0];
 let n=0;while(addDays(today,-n)>f)n++;let r=0,b=0;for(let i=n;i>=0;i--){if(pct(d,addDays(today,-i))===1){r++;b=Math.max(b,r)}else r=0}
 let s=pct(d,today)===1?0:1,c=0;while(s<=n&&pct(d,addDays(today,-s))===1){c++;s++}return[c,b]}
const sumMonth=(a,m)=>a.reduce((t,e)=>t+((e.date||'').slice(0,7)===m?+e.amount||0:0),0);
function summary(d,tz,now=new Date()){const today=local(now,tz).key,t=d.habits.length,dn=d.habits.filter(h=>done(h,today)).length;
 const wk=[];for(let i=6;i>=0;i--){const k=addDays(today,-i);wk.push({k,p:pct(d,k)})}
 const a=wk.filter(x=>x.p!==null).map(x=>x.p),avg=a.length?a.reduce((x,y)=>x+y,0)/a.length:null,[cur,best]=streaks(d,today);
 let r30=null;if(t){let s=0;for(let i=0;i<30;i++)s+=pct(d,addDays(today,-i));r30=s/30}
 const gp=d.goals.length?d.goals.reduce((x,g)=>x+prog(g),0)/d.goals.length:null,c=[];
 if(t){c.push([.3,dn/t]);if(a.length)c.push([.3,avg]);c.push([.2,Math.min(cur/30,1)])}if(gp!==null)c.push([.2,gp]);
 let w=0,v=0;c.forEach(x=>{w+=x[0];v+=x[0]*x[1]});const m=today.slice(0,7),pm=addDays(m+'-01',-1).slice(0,7),saved=sumMonth(d.savings,m),spent=sumMonth(d.expenses,m);
 return{today,habits:t,doneToday:dn,wk,avg7:avg,rate30:r30,cur,best,goalsAvg:gp,score:w?Math.round(v/w*100):null,month:m,saved,spent,net:saved-spent,prevSpent:sumMonth(d.expenses,pm),budget:+d.budget||0}}
module.exports={validTz,local,fmtDay,addDays,done,pct,tasksOn,taskDone,rDone,prog,streaks,summary,sumMonth};
