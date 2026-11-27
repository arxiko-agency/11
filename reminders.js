'use strict';
// Reminder content + server-side email scheduler (time-zone aware). Browser/in-app reminders run in the page.
const A=require('./analytics'),mail=require('./mail');
const KINDS=['habits','routines','goals','planner'];
const TITLE={habits:'Habit check-in',routines:'Routine reminder',goals:'Goal check-in',planner:'Your plan for today'};
const num=n=>(+n||0).toLocaleString('en-US',{maximumFractionDigits:2});
// Returns lines to show, or null when there is nothing worth reminding about (e.g. everything already done).
function compose(kind,d,tz,now=new Date(),cur='INR'){const k=A.local(now,tz).key;
 if(kind==='habits'){const left=d.habits.filter(h=>!A.done(h,k));return left.length?[`${left.length} of ${d.habits.length} habits still to do today: ${left.slice(0,6).map(h=>h.name).join(', ')}${left.length>6?'…':''}`]:null}
 if(kind==='routines'){const o=d.routines.filter(r=>r.steps.length&&A.rDone(r,k)<1);return o.length?o.map(r=>`${r.name}: ${((r.log&&r.log[k])||[]).length} of ${r.steps.length} steps done`):null}
 if(kind==='goals'){const o=d.goals.filter(g=>g.current<g.target);return o.length?o.slice(0,5).map(g=>`${g.name}: ${Math.round(A.prog(g)*100)}% (${cur} ${num(g.current)} of ${num(g.target)})${g.date?`, target ${g.date}`:''}`):null}
 if(kind==='planner'){const o=A.tasksOn(d,k).filter(t=>!A.taskDone(t,k)).sort((a,b)=>(a.time||'99').localeCompare(b.time||'99'));return o.length?o.slice(0,8).map(t=>`${t.time||'Anytime'}  ${t.name}${t.pri==='High'?' (high priority)':''}`):null}
 return null}
function tick(db,{now=new Date(),appUrl='http://localhost:3000'}={}){const out=[];
 const users=db.prepare('SELECT u.id,u.email,u.name,a.json FROM users u JOIN app_data a ON a.user_id=u.id WHERE u.rem_email=1 AND u.email_verified=1').all();
 for(const u of users){let d;try{d=JSON.parse(u.json)}catch{continue}const rem=d.rem;if(!rem||!rem.on||!rem.email)continue;const tz=typeof rem.tz==='string'&&A.validTz(rem.tz)?rem.tz:'UTC',L=A.local(now,tz);
  for(const kind of KINDS){const c=rem[kind];if(!c||!c.on||!/^\d\d:\d\d$/.test(c.time))continue;const diff=L.min-(+c.time.slice(0,2)*60+ +c.time.slice(3));if(diff<0||diff>=5)continue;
   const r=db.prepare('INSERT OR IGNORE INTO reminder_log(user_id,kind,day,result) VALUES(?,?,?,?)').run(u.id,kind,L.key,'claimed');if(!r.changes)continue;
   const lines=compose(kind,d,tz,now,d.cur||'INR');if(!lines){db.prepare('UPDATE reminder_log SET result=? WHERE user_id=? AND kind=? AND day=?').run('nothing_to_remind',u.id,kind,L.key);continue}
   const m=mail.reminderEmail(u.name,TITLE[kind],lines,appUrl);out.push(mail.send({to:u.email,...m}).then(s=>{db.prepare('UPDATE reminder_log SET result=? WHERE user_id=? AND kind=? AND day=?').run(s.sent?'sent':'failed:'+(s.reason||''),u.id,kind,L.key);return{user:u.id,kind,sent:s.sent}}))}}
 return Promise.all(out)}
module.exports={compose,tick,KINDS,TITLE};
