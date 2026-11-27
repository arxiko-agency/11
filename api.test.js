// In-process API tests with the dev "console" email provider. Run: node tests/api.test.js
process.env.EMAIL_PROVIDER='console';process.env.DB_PATH=':memory:';process.env.PORT='3333';process.env.APP_URL='http://localhost:3333';process.env.DISABLE_SCHEDULER='1';process.env.NODE_ENV='test';
const mails=[],ol=console.log;console.log=(...a)=>{const s=a.join(' ');if(s.includes('[email:console]'))mails.push(s);else ol(...a)};
const {db,REM}=require('../server.js');const B='http://localhost:3333';let pass=0,fail=0;
const ok=(n,c,d='')=>{c?pass++:fail++;ol((c?'PASS ':'FAIL ')+n+(c?'':'  '+d))};
class U{constructor(){this.c=''}async r(m,p,b){const r=await fetch(B+p,{method:m,headers:{'Content-Type':'application/json',Cookie:this.c},body:b?JSON.stringify(b):undefined});const sc=r.headers.getSetCookie();if(sc.length)this.c=sc[0].split(';')[0];const ct=r.headers.get('content-type')||'';return{s:r.status,j:ct.includes('json')?await r.json():null,t:ct.includes('json')?'':Buffer.from(await r.arrayBuffer()),h:r.headers}}}
const link=(k)=>{const m=mails.filter(x=>x.includes('?'+k+'=')).pop();return m&&/\?\w+=([\w-]+)/.exec(m)[1]};
const DATA=(o={})=>({name:'X',habits:[{id:1,name:'Read',cat:'Mind',rem:'20:00',log:{}}],savings:[{date:'2026-11-05',amount:500,note:'=HYPERLINK("x")'}],goals:[{id:1,name:'Trip',target:1000,current:250,cat:'Money',date:'2026-12-01'}],expenses:[{date:'2026-11-06',amount:120.5,cat:'Food',note:'lunch, "big"'}],tasks:[{id:1,name:'Call',time:'09:00',pri:'High',date:'2026-11-27',done:{}}],routines:[{id:1,name:'AM',steps:['a','b'],log:{}}],budget:0,theme:'auto',cur:'USD',...o});
(async()=>{
 await new Promise(r=>setTimeout(r,300));
 // ---------- A. email verification
 const a=new U();let r=await a.r('POST','/api/register',{email:'a@x.com',password:'longpassword1',name:'Ann'});
 ok('register ok + email sent flag',r.s===200&&r.j.emailSent===true&&r.j.verificationRequired===true&&r.j.emailVerified===false);
 const vt=link('verify');ok('verification email contains a token link',!!vt&&vt.length>30);
 ok('token stored hashed (not plaintext)',!db.prepare('SELECT 1 x FROM tokens WHERE hash=?').get(vt));
 r=await a.r('PUT','/api/data',{rev:0,data:DATA()});ok('unverified user can still save basic data',r.s===200);
 db.prepare("update users set plan='pro',plan_status='active' where email='a@x.com'").run();
 r=await a.r('GET','/api/journal');ok('unverified blocked from journal (403 verify_required)',r.s===403&&r.j.code==='verify_required');
 r=await a.r('GET','/api/export/goals?format=csv');ok('unverified blocked from export',r.s===403&&r.j.code==='verify_required');
 r=await a.r('POST','/api/billing/checkout',{plan:'pro'});ok('unverified blocked from checkout',r.s===403);
 r=await a.r('POST','/api/resend-verification',{});ok('resend within cooldown -> 429',r.s===429);
 r=await a.r('POST','/api/verify',{token:'nope'});ok('bad token rejected',r.s===400&&r.j.code==='invalid_token');
 db.prepare("update tokens set created=created-120000 where user_id=1").run();
 r=await a.r('POST','/api/resend-verification',{});const vt2=link('verify');ok('resend after cooldown sends new link',r.s===200&&vt2!==vt);
 r=await a.r('POST','/api/verify',{token:vt});ok('old link invalid after resend',r.s===400);
 db.prepare("update tokens set expires=1 where user_id=1").run();r=await a.r('POST','/api/verify',{token:vt2});ok('expired token rejected',r.s===400);
 db.prepare("update tokens set expires=?").run(Date.now()+1e5);
 await a.r('POST','/api/resend-verification',{}); // cooldown may apply; fall back to a fresh token from DB-cleared state
 db.prepare("delete from tokens").run();db.prepare("update users set email_verified=0 where id=1").run();db.prepare("update tokens set created=0").run();
 r=await a.r('POST','/api/resend-verification',{});const vt3=link('verify');
 r=await a.r('POST','/api/verify',{token:vt3});ok('valid token verifies',r.s===200);
 r=await a.r('POST','/api/verify',{token:vt3});ok('token is one-time',r.s===400);
 r=await a.r('GET','/api/me');ok('/me shows verified',r.j.emailVerified===true);
 r=await a.r('GET','/api/journal');ok('verified pro user can use journal',r.s===200);
 // ---------- B. password recovery
 r=await new U().r('POST','/api/forgot',{email:'nobody@x.com'});const m0=mails.length;ok('forgot for unknown email: same generic 200, no email',r.s===200&&r.j.ok&&!mails.slice(m0).length);
 const n0=mails.length;r=await new U().r('POST','/api/forgot',{email:'a@x.com'});const rt=link('reset');ok('forgot sends reset link',r.s===200&&mails.length===n0+1&&!!rt);
 const sess=a.c;r=await new U().r('POST','/api/reset',{token:rt,password:'short'});ok('reset rejects weak password (token kept)',r.s===400&&r.j.code==='invalid');
 r=await new U().r('POST','/api/reset',{token:'bad',password:'brandnewpassword1'});ok('reset rejects bad token',r.s===400&&r.j.code==='invalid_token');
 r=await new U().r('POST','/api/reset',{token:rt,password:'brandnewpassword1'});ok('reset with valid token',r.s===200);
 r=await a.r('GET','/api/me');ok('old sessions invalidated after reset',r.s===401);
 r=await new U().r('POST','/api/reset',{token:rt,password:'anotherpassword11'});ok('reset token is one-time',r.s===400);
 r=await new U().r('POST','/api/login',{email:'a@x.com',password:'longpassword1'});ok('old password no longer works',r.s===401);
 const a2=new U();r=await a2.r('POST','/api/login',{email:'a@x.com',password:'brandnewpassword1'});ok('new password works',r.s===200);
 db.prepare("delete from tokens").run();await new U().r('POST','/api/forgot',{email:'a@x.com'});const rt2=link('reset');db.prepare("update tokens set expires=1").run();
 r=await new U().r('POST','/api/reset',{token:rt2,password:'brandnewpassword2'});ok('expired reset token rejected',r.s===400);
 // ---------- D. exports + isolation
 r=await a2.r('GET','/api/me');
 const as=await a2.r('GET','/api/data');await a2.r('PUT','/api/data',{rev:as.j.rev,data:DATA({habits:[{id:1,name:'Read',cat:'Mind',rem:'20:00',log:{'2026-11-26':1,'2026-11-27':1}}]})});
 const b=new U();await b.r('POST','/api/register',{email:'b@x.com',password:'longpassword2'});db.prepare("update users set email_verified=1 where email='b@x.com'").run();
 await b.r('PUT','/api/data',{rev:0,data:DATA({name:'B',goals:[{id:9,name:'BOBS-SECRET-GOAL',target:5,current:1}],habits:[],expenses:[],savings:[],tasks:[],routines:[]})});
 for(const t of ['planner','habits','goals','routines','money','calendar']){r=await a2.r('GET',`/api/export/${t}?format=csv`);ok(`CSV ${t}: 200 text/csv`,r.s===200&&r.h.get('content-type').startsWith('text/csv')&&/attachment; filename="dailyflow-/.test(r.h.get('content-disposition')))}
 r=await a2.r('GET','/api/export/goals?format=csv');const gcsv=r.t.toString('utf8');ok('goals CSV accurate row',gcsv.includes('Trip,Money,1000,250,25,750,2026-12-01,In progress,USD'),gcsv);ok("goals CSV excludes other user's data",!gcsv.includes('BOBS-SECRET'));
 r=await b.r('GET','/api/export/goals?format=csv');ok('other user exports only their own data',r.t.toString().includes('BOBS-SECRET-GOAL')&&!r.t.toString().includes('Trip'));
 r=await a2.r('GET','/api/export/money?format=csv&month=2026-11');const mcsv=r.t.toString('utf8');ok('money CSV: amounts, currency, quoting',mcsv.includes('expense,2026-11-06,Food,120.5,USD,"lunch, ""big"""'),mcsv);ok('money CSV: formula injection neutralised',mcsv.includes(`"'=HYPERLINK(""x"")"`)||mcsv.includes("'=HYPERLINK"),mcsv);
 r=await a2.r('GET','/api/export/habits?format=csv');ok('habits CSV lists completions',r.t.toString().includes('Read,Mind,2026-11-26,1')&&r.t.toString().includes('Read,Mind,2026-11-27,1'));
 r=await a2.r('GET','/api/export/calendar?format=csv&month=2026-11');const cl=r.t.toString().trim().split('\r\n');ok('calendar CSV: header + 30 days',cl.length===31,String(cl.length));ok('calendar CSV: day 27 correct',cl.find(x=>x.startsWith('2026-11-27'))==='2026-11-27,Fri,1,1,100,0,1,','' +cl.find(x=>x.startsWith('2026-11-27')));
 r=await new U().r('GET','/api/export/goals?format=csv');ok('unauthenticated export -> 401',r.s===401);
 r=await a2.r('GET','/api/export/nope?format=csv');ok('unknown export type -> 404',r.s===404);
 r=await a2.r('GET','/api/export/goals?format=xls');ok('bad format -> 400',r.s===400);
 r=await b.r('GET','/api/export/goals?format=pdf');ok('free plan PDF -> 402',r.s===402&&r.j.code==='upgrade_required');
 r=await b.r('GET','/api/export/journal?format=csv');ok('free plan journal export -> 402',r.s===402);
 for(const t of ['planner','habits','goals','routines','money','calendar','report']){r=await a2.r('GET',`/api/export/${t}?format=pdf&month=2026-11`);ok(`PDF ${t}: valid PDF`,r.s===200&&r.t.slice(0,5).toString()==='%PDF-'&&r.t.slice(-6).toString().includes('%%EOF')&&r.h.get('content-type')==='application/pdf',r.s+'')}
 await a2.r('POST','/api/journal',{day:'2026-11-27',title:'Day',body:'Line one\n\nLine two',mood:4});
 r=await a2.r('GET','/api/export/journal?format=csv');ok('journal CSV (pro)',r.s===200&&r.t.toString().includes('2026-11-27,4,Day,"Line one'));r=await a2.r('GET','/api/export/journal?format=pdf');ok('journal PDF (pro)',r.s===200&&r.t.slice(0,4).toString()==='%PDF');
 require('fs').writeFileSync('/tmp/report.pdf',(await a2.r('GET','/api/export/report?format=pdf')).t);require('fs').writeFileSync('/tmp/habits.pdf',(await a2.r('GET','/api/export/habits?format=pdf')).t);require('fs').writeFileSync('/tmp/money.pdf',(await a2.r('GET','/api/export/money?format=pdf&month=2026-11')).t);
 // ---------- C. reminders (server email scheduler, time-zone aware)
 const sd=await a2.r('GET','/api/data'),rem=(tz,t)=>({on:true,browser:false,email:true,tz,habits:{on:true,time:t},routines:{on:true,time:'07:30'},goals:{on:false,time:'18:00'},planner:{on:false,time:'08:00'}});
 r=await a2.r('PUT','/api/data',{rev:sd.j.rev,data:DATA({rem:rem('Asia/Kolkata','20:00'),habits:[{id:1,name:'Read',log:{}},{id:2,name:'Run',log:{}}]})});ok('reminder prefs saved & validated',r.s===200);
 const g=await a2.r('GET','/api/data');ok('prefs persisted with tz',g.j.data.rem.tz==='Asia/Kolkata'&&g.j.data.rem.habits.time==='20:00'&&g.j.data.rem.email===true);
 let m1=mails.length;await REM.tick(db,{now:new Date('2026-11-27T20:00:00Z')});ok('no email at 20:00 UTC (it is 01:30 IST next day)',mails.length===m1);
 await REM.tick(db,{now:new Date('2026-11-27T14:30:00Z')});ok('habit reminder fires at 20:00 IST (14:30 UTC)',mails.length===m1+1&&/2 of 2 habits still to do/.test(mails[mails.length-1]),mails[mails.length-1]);
 await REM.tick(db,{now:new Date('2026-11-27T14:33:00Z')});ok('not sent twice the same day',mails.length===m1+1);
 await REM.tick(db,{now:new Date('2026-11-28T14:30:00Z')});ok('fires again next day',mails.length===m1+2);
 const gr=await a2.r('GET','/api/data');await a2.r('PUT','/api/data',{rev:gr.j.rev,data:{...gr.j.data,habits:gr.j.data.habits.map(h=>({...h,log:{'2026-11-29':1}}))}});
 await REM.tick(db,{now:new Date('2026-11-29T14:30:00Z')});ok('skips reminder when everything is already done',mails.length===m1+2&&db.prepare("select result from reminder_log where day='2026-11-29'").get().result==='nothing_to_remind');
 const gx=await a2.r('GET','/api/data');await a2.r('PUT','/api/data',{rev:gx.j.rev,data:{...gx.j.data,rem:{...gx.j.data.rem,email:false}}});await REM.tick(db,{now:new Date('2026-11-30T14:30:00Z')});ok('email off => nothing sent',mails.length===m1+2);
 r=await a2.r('PUT','/api/data',{rev:(await a2.r('GET','/api/data')).j.rev,data:DATA({rem:{on:true,tz:'Not/AZone',habits:{on:true,time:'25:99'}}})});const sg=await a2.r('GET','/api/data');ok('invalid tz/time sanitised',sg.j.data.rem.tz==='UTC'&&sg.j.data.rem.habits.time==='20:00');
 r=await a2.r('PUT','/api/data',{rev:sg.j.rev,data:DATA({habits:[{name:{x:1},log:{}}],goals:[{name:'g',target:'abc',current:0}]})});ok('malformed numbers rejected',r.s===400);

 // ---------- E & F. Dashboard customization, custom templates & Stripe webhook verification
 const curRev=(await a2.r('GET','/api/data')).j.rev;
 r=await a2.r('PUT','/api/data',{rev:curRev,data:DATA({dashboard:{order:['kpis','hero','today_habits','week_chart','upcoming','spending_goals'],hidden:['week_chart']},customTemplates:[{id:'t1',name:'Deep Focus',tod:'Morning',steps:['Clear desk','90m sprint']}]})});
 ok('dashboard preferences and custom template saved',r.s===200);
 const dSaved=await a2.r('GET','/api/data');
 ok('dashboard order/hidden persisted',dSaved.j.data.dashboard.order[0]==='kpis'&&dSaved.j.data.dashboard.hidden.includes('week_chart'));
 ok('custom template persisted',dSaved.j.data.customTemplates.length===1&&dSaved.j.data.customTemplates[0].name==='Deep Focus');
 const bRev=(await b.r('GET','/api/data')).j.rev;
 r=await b.r('PUT','/api/data',{rev:bRev,data:DATA({customTemplates:[{id:'1',name:'T1',steps:['a']},{id:'2',name:'T2',steps:['b']}]})});
 ok('free plan custom template limit enforced (402)',r.s===402&&r.j.code==='upgrade_required');


 // Expired past_due subscription falls back to free plan
 db.prepare("update users set plan='pro',plan_status='past_due',current_period_end=? where email='a@x.com'").run(Date.now()-10000);
 r=await a2.r('GET','/api/me');
 ok('expired past_due subscription downgrades to free',r.j.plan==='free');
 // Forged/unsigned webhook rejected when secret is configured, and valid HMAC signature accepted
 const cryptoMod=require('node:crypto');
 process.env.STRIPE_WEBHOOK_SECRET='whsec_test_secret_123';
 const whPayload=JSON.stringify({id:'evt_test_1',type:'checkout.session.completed',data:{object:{mode:'subscription',customer:'cus_test_1',client_reference_id:'1'}}});
 const rUnsigned=await fetch(B+'/api/billing/webhook',{method:'POST',headers:{'Content-Type':'application/json'},body:whPayload});
 ok('unsigned webhook rejected',rUnsigned.status===400);
 const ts=Math.floor(Date.now()/1e3);
 const sig=cryptoMod.createHmac('sha256','whsec_test_secret_123').update(ts+'.'+whPayload).digest('hex');
 const rSigned=await fetch(B+'/api/billing/webhook',{method:'POST',headers:{'Content-Type':'application/json','Stripe-Signature':`t=${ts},v1=${sig}`},body:whPayload});
 ok('valid signed webhook accepted & idempotent',rSigned.status===200);
 const rDup=await fetch(B+'/api/billing/webhook',{method:'POST',headers:{'Content-Type':'application/json','Stripe-Signature':`t=${ts},v1=${sig}`},body:whPayload});
 ok('duplicate webhook event ignored cleanly',rDup.status===200);
 delete process.env.STRIPE_WEBHOOK_SECRET;

 ol(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0)})().catch(e=>{ol('CRASH',e);process.exit(2)});
