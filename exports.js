'use strict';
// Builds export content (CSV + PDF) from ONE user's data. Callers pass only the authenticated user's data.
const A=require('./analytics'),{Doc,C}=require('./pdf');
const TYPES=['planner','habits','goals','routines','money','calendar','journal','report'];
const PRO_ONLY={journal:'pro',report:'pro'}; // PDF for everything needs pro (checked by server)
const num=(n,d=2)=>(+n||0).toLocaleString('en-US',{maximumFractionDigits:d});
const WD=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],wd=k=>WD[new Date(k+'T00:00:00Z').getUTCDay()];
const p100=v=>v===null||v===undefined?'-':Math.round(v*100)+'%';
function build(type,{d,journal,tz,now,month,cur}){const S=A.summary(d,tz,now),today=S.today,m=/^\d{4}-\d{2}$/.test(month||'')?month:S.month,M=n=>`${cur} ${num(n)}`;
 const R={type,title:'',sub:'',kpis:[],sections:[],csv:0};const gen=`Generated ${today} (${tz})`;
 const byDate=(a,b)=>String(a.date).localeCompare(String(b.date));
 if(type==='planner'){R.title='Daily planner';R.sub=`All tasks, with status as of ${today}. ${gen}`;
  const ts=[...d.tasks].sort((a,b)=>(a.rec?'0':a.date||'').localeCompare(b.rec?'0':b.date||'')||(a.time||'99').localeCompare(b.time||'99'));
  const rows=ts.map(t=>{const dn=t.done||{},cnt=Object.keys(dn).length;return[t.rec?'Every day':t.date||'',t.time||'Any time',t.pri||'Medium',t.name,t.rec?'Daily':'Once',t.rec?(dn[today]?'Done today':'Open today'):(dn[t.date]?'Done':(t.date<today?'Overdue':'Open')),t.rec?cnt:(dn[t.date]?1:0)]});
  const td=A.tasksOn(d,today);R.kpis=[['Tasks',ts.length],['Today',`${td.filter(t=>A.taskDone(t,today)).length}/${td.length} done`],['Overdue',ts.filter(t=>!t.rec&&t.date<today&&!(t.done&&t.done[t.date])).length]];
  R.sections=[{title:'Tasks',cols:[{h:'Date',w:1.2},{h:'Time',w:1},{h:'Priority',w:1},{h:'Task',w:3.4},{h:'Repeat',w:.9},{h:'Status',w:1.2},{h:'Days done',w:.9,align:'r'}],rows}]}
 else if(type==='habits'){R.title='Habits & completion history';R.sub=gen;const T=d.habits.length;
  const hs=h=>{let n=0,i=A.done(h,today)?0:1;while(i<500&&A.done(h,A.addDays(today,-i))){n++;i++}return n},c30=h=>{let n=0;for(let i=0;i<30;i++)if(A.done(h,A.addDays(today,-i)))n++;return n};
  R.kpis=[['Habits',T],['Done today',`${S.doneToday}/${T}`],['7-day average',p100(S.avg7)],['30-day rate',p100(S.rate30)],['Current streak',S.cur+' days'],['Best streak',S.best+' days']];
  const hist=[];d.habits.forEach(h=>Object.keys(h.log||{}).filter(k=>h.log[k]).sort().forEach(k=>hist.push([h.name,h.cat||'',k,1])));
  R.sections=[{title:'Completion history',cols:[{h:'Habit',w:3},{h:'Category',w:1.5},{h:'Date',w:1.5},{h:'Completed',w:1,align:'r'}],rows:hist,pdf:false},
   {title:'Summary',cols:[{h:'Habit',w:3},{h:'Category',w:1.4},{h:'Reminder',w:1},{h:'Streak',w:.9,align:'r'},{h:'Last 30 days',w:1.2,align:'r'},{h:'All time',w:1,align:'r'}],rows:d.habits.map(h=>[h.name,h.cat||'-',h.rem||'-',hs(h)+'d',c30(h)+'/30',Object.keys(h.log||{}).filter(k=>h.log[k]).length]),csv:false}];
  R.render=doc=>{if(!T)return;doc.h2('Last 28 days');const L=118,cell=9.5,gap=1.4;doc.ensure(16);
   d.habits.forEach(h=>{doc.ensure(16);doc.t(doc.m,doc.y-8,h.name.slice(0,26),8.5);for(let j=0;j<28;j++){const k=A.addDays(today,-(27-j));doc.rect(doc.m+L+j*(cell+gap),doc.y-10,cell,cell,A.done(h,k)?C.em:C.sage)}doc.y-=15});
   doc.t(doc.m+L,doc.y-8,'oldest',7,{c:C.mut});doc.t(doc.m+L+28*(cell+gap)-gap,doc.y-8,'today',7,{c:C.mut,align:'r'});doc.y-=14;
   doc.h2('Full history');doc.table(R.sections[0].cols,R.sections[0].rows)}}
 else if(type==='goals'){R.title='Goals';R.sub=gen;const st=g=>g.current>=g.target?'Completed':(g.date&&g.date<today?'Overdue':'In progress');
  R.kpis=[['Goals',d.goals.length],['Completed',d.goals.filter(g=>g.current>=g.target).length],['Average progress',p100(S.goalsAvg)],['Total saved toward goals',M(d.goals.reduce((a,g)=>a+(+g.current||0),0))]];
  R.sections=[{title:'Goals',cols:[{h:'Goal',w:2.6},{h:'Category',w:1.2},{h:'Target',w:1.3,align:'r'},{h:'Current',w:1.3,align:'r'},{h:'Progress',w:1,align:'r'},{h:'Remaining',w:1.3,align:'r'},{h:'Target date',w:1.2},{h:'Status',w:1.1}],
   rows:d.goals.map(g=>[g.name,g.cat||'',M(g.target),M(g.current),p100(A.prog(g)),M(Math.max(g.target-g.current,0)),g.date||'',st(g)]),
   csvCols:['goal','category','target','current','progress_percent','remaining','target_date','status','currency'],csvRows:d.goals.map(g=>[g.name,g.cat||'',g.target,g.current,Math.round(A.prog(g)*1000)/10,Math.max(g.target-g.current,0),g.date||'',st(g),cur])}]}
 else if(type==='routines'){R.title='Routines';R.sub=gen;const hist=[];d.routines.forEach(r=>Object.keys(r.log||{}).sort().forEach(k=>{const n=(r.log[k]||[]).length;if(n)hist.push([r.name,k,n,r.steps.length,Math.round(n/(r.steps.length||1)*100)+'%'])}));
  const wk=r=>{let n=0;for(let i=0;i<7;i++)if(r.steps.length&&A.rDone(r,A.addDays(today,-i))===1)n++;return n};
  R.kpis=[['Routines',d.routines.length],['Steps in total',d.routines.reduce((a,r)=>a+r.steps.length,0)],['Logged days',hist.length]];
  R.sections=[{title:'Completion history',cols:[{h:'Routine',w:2.5},{h:'Date',w:1.5},{h:'Steps done',w:1,align:'r'},{h:'Steps total',w:1,align:'r'},{h:'Completion',w:1,align:'r'}],rows:hist.reverse(),pdf:false,csvCols:['routine','date','steps_completed','steps_total','completion']},
   {title:'Routine steps',cols:[{h:'Routine',w:2},{h:'Steps',w:5},{h:'Full days (7d)',w:1.3,align:'r'}],rows:d.routines.map(r=>[r.name,r.steps.map((s,i)=>`${i+1}. ${s}`).join('   '),wk(r)+'/7']),csv:false}];
  R.render=doc=>{if(hist.length){doc.h2('Completion history');doc.table(R.sections[0].cols,R.sections[0].rows.slice(0,300))}}}
 else if(type==='money'){R.title='Money tracking';R.sub=`Selected month ${m}. ${gen}`;const tx=[...d.savings.map(e=>({...e,type:'Saving',cat:''})),...d.expenses.map(e=>({...e,type:'Expense'}))].sort((a,b)=>byDate(b,a));
  const sm=A.sumMonth(d.savings,m),ex=A.sumMonth(d.expenses,m);R.kpis=[['Saved ('+m+')',M(sm)],['Spent ('+m+')',M(ex)],['Net',M(sm-ex)],['Budget used',+d.budget>0?p100(ex/d.budget):'no budget set']];
  R.sections=[{title:'Transactions',cols:[{h:'Date',w:1.2},{h:'Type',w:1},{h:'Category',w:1.4},{h:'Amount',w:1.3,align:'r'},{h:'Note',w:3}],rows:tx.map(e=>[e.date,e.type,e.cat,M(e.amount),e.note||'']),
   csvCols:['type','date','category','amount','currency','note'],csvRows:tx.map(e=>[e.type.toLowerCase(),e.date,e.cat,e.amount,cur,e.note||'']),pdf:false}];
  R.render=doc=>{const ms=[];for(let i=5;i>=0;i--){const k=A.addDays(m+'-01',-30*i).slice(0,7);if(!ms.includes(k))ms.push(k)}
   doc.h2('Last months');doc.table([{h:'Month',w:1.5},{h:'Saved',w:1.5,align:'r'},{h:'Spent',w:1.5,align:'r'},{h:'Net',w:1.5,align:'r'}],ms.map(k=>[k,M(A.sumMonth(d.savings,k)),M(A.sumMonth(d.expenses,k)),M(A.sumMonth(d.savings,k)-A.sumMonth(d.expenses,k))]));
   const cats={};d.expenses.filter(e=>(e.date||'').slice(0,7)===m).forEach(e=>cats[e.cat||'General']=(cats[e.cat||'General']||0)+e.amount);const cl=Object.entries(cats).sort((a,b)=>b[1]-a[1]);
   if(cl.length){doc.h2('Spending by category, '+m);doc.bars(cl.map(([label,value])=>({label,value})),M)}
   doc.h2('Transactions'+(tx.length>300?' (latest 300 of '+tx.length+'; the CSV has all)':''));doc.table(R.sections[0].cols,R.sections[0].rows.slice(0,300))}}
 else if(type==='calendar'){R.title='Calendar '+m;R.sub=gen;const last=new Date(Date.UTC(+m.slice(0,4),+m.slice(5),0)).getUTCDate(),rows=[],raw=[];let hd=0;
  for(let i=1;i<=last;i++){const k=m+'-'+String(i).padStart(2,'0'),p=A.pct(d,k),ts=A.tasksOn(d,k),gs=d.goals.filter(g=>g.date===k).map(g=>g.name);hd+=d.habits.filter(h=>A.done(h,k)).length;
   rows.push([k,wd(k),d.habits.length?`${d.habits.filter(h=>A.done(h,k)).length}/${d.habits.length}`:'-',p100(p),`${ts.filter(t=>A.taskDone(t,k)).length}/${ts.length}`,gs.join('; ')]);
   raw.push([k,wd(k),d.habits.filter(h=>A.done(h,k)).length,d.habits.length,p===null?'':Math.round(p*1000)/10,ts.filter(t=>A.taskDone(t,k)).length,ts.length,gs.join('; ')])}
  R.kpis=[['Habit check-ins',hd],['Goals due',d.goals.filter(g=>(g.date||'').slice(0,7)===m).length]];
  R.sections=[{title:'Daily overview',cols:[{h:'Date',w:1.3},{h:'Day',w:.8},{h:'Habits done',w:1.1,align:'r'},{h:'Completion',w:1.1,align:'r'},{h:'Tasks done',w:1.1,align:'r'},{h:'Goals due',w:3}],rows,
   csvCols:['date','weekday','habits_done','habits_total','habit_completion_percent','tasks_done','tasks_total','goals_due'],csvRows:raw}]}
 else if(type==='journal'){R.title='Journal';R.sub=`${journal.length} entries. ${gen}`;R.kpis=[['Entries',journal.length],['Average mood',journal.filter(e=>e.mood).length?num(journal.filter(e=>e.mood).reduce((a,e)=>a+e.mood,0)/journal.filter(e=>e.mood).length,1)+'/5':'-']];
  R.sections=[{title:'Entries',cols:[{h:'Date',w:1},{h:'Mood',w:.6},{h:'Title',w:2},{h:'Entry',w:6}],rows:journal.map(e=>[e.day,e.mood||'',e.title||'',e.body]),csvCols:['date','mood','title','entry'],pdf:false}];
  R.render=doc=>{if(!journal.length)doc.para('No journal entries yet.');for(const e of journal){doc.ensure(44);doc.gap(6);doc.rect(doc.m,doc.y-16,doc.W-2*doc.m,16,C.sage);doc.t(doc.m+6,doc.y-11.5,`${e.day}${e.mood?'   Mood '+e.mood+'/5':''}${e.title?'   '+e.title:''}`.slice(0,110),9,{bold:true});doc.y-=22;
    for(const para of String(e.body).split(/\n+/))doc.para(para,9.5,C.ink);}}}
 else if(type==='report'){R.title='Analytics report';R.sub=gen;const T=d.habits.length;
  const rank=d.habits.map(h=>{let n=0;for(let i=0;i<30;i++)if(A.done(h,A.addDays(today,-i)))n++;return[h.name,n/30]}).sort((a,b)=>b[1]-a[1]);
  const tt=Array(7).fill(0),cc=Array(7).fill(0);if(T)for(let i=0;i<28;i++){const k=A.addDays(today,-i),w=new Date(k+'T00:00:00Z').getUTCDay();tt[w]+=A.pct(d,k);cc[w]++}
  const bw=tt.map((v,i)=>v/cc[i]),best=T?bw.indexOf(Math.max(...bw)):-1;
  const metrics=[['Life score',S.score??''],['Habits tracked',T],['Completed today',`${S.doneToday}/${T}`],['7-day average (%)',S.avg7===null?'':Math.round(S.avg7*100)],['30-day completion rate (%)',S.rate30===null?'':Math.round(S.rate30*100)],['Current streak (days)',S.cur],['Best streak (days)',S.best],['Average goal progress (%)',S.goalsAvg===null?'':Math.round(S.goalsAvg*100)],['Saved this month',S.saved],['Spent this month',S.spent],['Net this month',S.net],['Spent last month',S.prevSpent],['Currency',cur]];
  R.kpis=[['Life score',S.score??'-'],['Current streak',S.cur+' days'],['7-day average',p100(S.avg7)],['30-day rate',p100(S.rate30)],['Saved this month',M(S.saved)],['Spent this month',M(S.spent)],['Net',M(S.net)],['Goal progress',p100(S.goalsAvg)]];
  R.sections=[{title:'Metrics',cols:[{h:'Metric',w:3},{h:'Value',w:2,align:'r'}],rows:metrics.map(([a,b])=>[a,String(b)]),csvCols:['metric','value'],csvRows:metrics,pdf:false}];
  R.render=doc=>{doc.h2('Habits, last 7 days');doc.bars(S.wk.map(x=>({label:x.k.slice(5)+' '+wd(x.k),value:x.p===null?0:x.p})),v=>Math.round(v*100)+'%');
   if(best>=0&&cc[best])doc.para(`You are most consistent on ${['Sundays','Mondays','Tuesdays','Wednesdays','Thursdays','Fridays','Saturdays'][best]} (${Math.round(bw[best]*100)}% over the last 4 weeks).`);
   if(rank.length){doc.h2('Habit ranking, last 30 days');doc.bars(rank.map(([label,value])=>({label:label.slice(0,22),value})),v=>Math.round(v*100)+'%')}
   doc.h2('Money');doc.para(`This month you saved ${M(S.saved)} and spent ${M(S.spent)} (net ${M(S.net)}). Last month's spending: ${M(S.prevSpent)}.${S.budget>0?` Budget used: ${Math.round(S.spent/S.budget*100)}%.`:''}`,9.5,C.ink);
   if(d.goals.length){doc.h2('Goals');doc.table([{h:'Goal',w:3},{h:'Progress',w:1,align:'r'},{h:'Current',w:1.4,align:'r'},{h:'Target',w:1.4,align:'r'}],d.goals.map(g=>[g.name,p100(A.prog(g)),M(g.current),M(g.target)]))}}}
 return R}
const cell=v=>{if(typeof v==='number'||typeof v==='bigint')return String(v);let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return/[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
function toCsv(R){const s=R.sections.find(x=>x.csv!==false);const head=s.csvCols||s.cols.map(c=>c.h.toLowerCase().replace(/\W+/g,'_').replace(/^_|_$/g,'')),rows=s.csvRows||s.rows;
 return'\uFEFF'+[head,...rows].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n'}
function toPdf(R){const doc=new Doc(R.title,R.sub);if(R.kpis.length)doc.kpis(R.kpis.map(k=>[String(k[0]),String(k[1])]));
 for(const s of R.sections){if(s.pdf===false)continue;doc.h2(s.title);doc.table(s.cols,s.rows)}
 if(R.render)R.render(doc);return doc.output()}
module.exports={TYPES,PRO_ONLY,build,toCsv,toPdf};
