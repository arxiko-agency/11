// DailyFlow backend. Zero npm dependencies: Node 22+ (node:sqlite, node:crypto, node:http).
'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const A=require('./lib/analytics'),mail=require('./lib/mail'),X=require('./lib/exports'),REM=require('./lib/reminders');
const PORT=+process.env.PORT||3000,DB=process.env.DB_PATH||'dailyflow.db';
const SECURE=process.env.NODE_ENV==='production';
const STRIPE_KEY=process.env.STRIPE_SECRET_KEY,STRIPE_WH=process.env.STRIPE_WEBHOOK_SECRET,APP_URL=process.env.APP_URL||`http://localhost:${PORT}`;
const PRICES={
 pro_monthly:process.env.STRIPE_PRICE_PRO_MONTHLY||process.env.STRIPE_PRICE_PRO,
 pro_yearly:process.env.STRIPE_PRICE_PRO_YEARLY||process.env.STRIPE_PRICE_PRO,
 premium_monthly:process.env.STRIPE_PRICE_PREMIUM_MONTHLY||process.env.STRIPE_PRICE_PREMIUM,
 premium_yearly:process.env.STRIPE_PRICE_PREMIUM_YEARLY||process.env.STRIPE_PRICE_PREMIUM
};
const db=new DatabaseSync(DB);db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL DEFAULT '',pw TEXT NOT NULL,plan TEXT NOT NULL DEFAULT 'free',stripe_customer TEXT,stripe_sub TEXT,plan_status TEXT NOT NULL DEFAULT 'none',created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS app_data(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,json TEXT NOT NULL,rev INTEGER NOT NULL DEFAULT 1,updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS journal(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,day TEXT NOT NULL,title TEXT NOT NULL DEFAULT '',body TEXT NOT NULL,mood INTEGER,created INTEGER NOT NULL,updated INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS j_user ON journal(user_id,day);
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,kind TEXT NOT NULL,expires INTEGER NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reminder_log(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,kind TEXT NOT NULL,day TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(user_id,kind,day));`);
for(const c of [
 'email_verified INTEGER NOT NULL DEFAULT 0',
 'rem_email INTEGER NOT NULL DEFAULT 0',
 "tz TEXT NOT NULL DEFAULT 'UTC'",
 "billing_interval TEXT NOT NULL DEFAULT 'monthly'",
 'current_period_end INTEGER',
 'cancel_at_period_end INTEGER NOT NULL DEFAULT 0'
])try{db.exec('ALTER TABLE users ADD COLUMN '+c)}catch(e){if(!/duplicate column/i.test(e.message))throw e}
const q=(s,...a)=>db.prepare(s).get(...a),all=(s,...a)=>db.prepare(s).all(...a),run=(s,...a)=>db.prepare(s).run(...a);
const now=()=>Date.now(),RANK={free:0,pro:1,premium:2};
const LIMITS={free:{goals:3,journal:false,templates:1},pro:{goals:Infinity,journal:true,templates:25},premium:{goals:Infinity,journal:true,templates:Infinity}};
const PLANS={
 free:{price:0,yearlyPrice:0,features:['Basic habit tracking','Basic daily planner','Up to 3 goals','1 custom routine template','Customizable dashboard','Reminders (in-app, browser, email)','CSV export of your data']},
 pro:{price:6,yearlyPrice:54,features:['Everything in Free','Unlimited goals','Up to 25 custom routine templates','Personal journal','Advanced analytics & reports','Branded PDF exports']},
 premium:{price:12,yearlyPrice:108,features:['Everything in Pro','Unlimited custom routine templates','Premium routine templates (Workout, Wind-down, Study)']}
};
class HttpError extends Error{constructor(s,m,code){super(m);this.s=s;this.code=code}}
const bad=m=>new HttpError(400,m,'invalid');
// ---- passwords: scrypt with per-user salt
const hashPw=pw=>{const s=crypto.randomBytes(16);return 's1$'+s.toString('base64')+'$'+crypto.scryptSync(pw,s,64).toString('base64')};
const checkPw=(pw,h)=>{const [,s,k]=h.split('$'),d=crypto.scryptSync(pw,Buffer.from(s,'base64'),64),e=Buffer.from(k,'base64');return e.length===d.length&&crypto.timingSafeEqual(d,e)};
const DUMMY=hashPw('x');
// ---- sessions: random token in httpOnly cookie, only its SHA-256 stored
const sha=t=>crypto.createHash('sha256').update(t).digest('hex');
function newSession(res,uid){const t=crypto.randomBytes(32).toString('base64url'),exp=now()+30*864e5;run('INSERT INTO sessions VALUES(?,?,?)',sha(t),uid,exp);
 res.setHeader('Set-Cookie',`df_sid=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${30*86400}${SECURE?'; Secure':''}`)}
const cookie=req=>((req.headers.cookie||'').match(/(?:^|; )df_sid=([\w-]+)/)||[])[1];
function authUser(req){const t=cookie(req);if(!t)return null;const s=q('SELECT * FROM sessions WHERE hash=?',sha(t));if(!s||s.expires<now())return null;return q('SELECT * FROM users WHERE id=?',s.user_id)}
function effPlan(u){
 if(u.plan_status==='canceled')return'free';
 if(u.current_period_end&&Number(u.current_period_end)<now()&&u.plan_status!=='active'&&u.plan_status!=='trialing')return'free';
 if(u.current_period_end&&Number(u.current_period_end)<now()&&u.cancel_at_period_end)return'free';
 if(!['active','trialing','past_due'].includes(u.plan_status))return'free';
 return u.plan;
}
const pub=u=>{const ep=effPlan(u);return{id:u.id,email:u.email,name:u.name,plan:ep,planStatus:u.plan_status,billingInterval:u.billing_interval||'monthly',currentPeriodEnd:u.current_period_end||null,cancelAtPeriodEnd:!!u.cancel_at_period_end,limits:{goals:LIMITS[ep].goals===Infinity?null:LIMITS[ep].goals,journal:LIMITS[ep].journal,templates:LIMITS[ep].templates===Infinity?null:LIMITS[ep].templates},hasBilling:!!u.stripe_customer,emailVerified:!!u.email_verified,verificationRequired:mail.enabled(),emailConfigured:mail.enabled()}};
const needVerified=u=>{if(mail.enabled()&&!u.email_verified)throw new HttpError(403,'Please verify your email first. Check your inbox or resend the email from the banner.','verify_required')};
function need(u,plan){if(RANK[effPlan(u)]<RANK[plan])throw new HttpError(402,`This needs the ${plan} plan.`,'upgrade_required')}
// ---- rate limit (in-memory, per IP+route)
const TRUST_PROXY=process.env.TRUST_PROXY==='1';const clientIp=req=>TRUST_PROXY?((req.headers['x-forwarded-for']||'').split(',')[0].trim()||req.socket.remoteAddress||''):(req.socket.remoteAddress||'');const hits=new Map();function limit(req,key,max,win){const k=key+clientIp(req),t=now(),a=(hits.get(k)||[]).filter(x=>t-x<win);if(a.length>=max)throw new HttpError(429,'Too many attempts. Try again later.','rate_limited');a.push(t);hits.set(k,a)}
// ---- body parsing
function body(req,max=1e6,raw){return new Promise((ok,no)=>{let n=0;const c=[];req.on('data',d=>{n+=d.length;if(n>max){no(new HttpError(413,'Payload too large'));req.destroy()}else c.push(d)});req.on('end',()=>{const b=Buffer.concat(c);if(raw)return ok(b);try{ok(b.length?JSON.parse(b):{})}catch{no(bad('Invalid JSON'))}});req.on('error',no)})}
const str=(v,min,max,f)=>{if(typeof v!=='string')throw bad(f+' must be text');v=v.trim();if(v.length<min||v.length>max)throw bad(`${f} must be ${min}-${max} characters`);return v};
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// ---- app data validation: shape check + plan limits (enforced server side)
const TM=/^([01]\d|2[0-3]):[0-5]\d$/,DEFT={habits:'20:00',routines:'07:30',goals:'18:00',planner:'08:00'};
const DEF_WIDGETS=['hero','kpis','today_habits','week_chart','upcoming','spending_goals'];
function sanitizeRem(r){r=r&&typeof r==='object'?r:{};const o={on:!!r.on,browser:!!r.browser,email:!!r.email,tz:typeof r.tz==='string'&&A.validTz(r.tz)?r.tz:'UTC'};for(const k in DEFT){const c=r[k]&&typeof r[k]==='object'?r[k]:{};o[k]={on:!!c.on,time:typeof c.time==='string'&&TM.test(c.time)?c.time:DEFT[k]}}return o}
function cleanDash(d){if(!d||typeof d!=='object'||Array.isArray(d))return{order:[...DEF_WIDGETS],hidden:[]};const seen=new Set(),order=(Array.isArray(d.order)?d.order:[]).map(String).filter(x=>DEF_WIDGETS.includes(x)&&!seen.has(x)&&seen.add(x));for(const w of DEF_WIDGETS)if(!seen.has(w))order.push(w);const hidden=[...new Set((Array.isArray(d.hidden)?d.hidden:[]).map(String).filter(x=>DEF_WIDGETS.includes(x)))];return{order,hidden}}
function cleanTemplate(t){if(!t||typeof t!=='object'||Array.isArray(t))throw bad('Invalid template');const id=String(t.id??Date.now()).slice(0,64),name=str(t.name,1,80,'Template name'),cat=str(t.cat??'Custom',0,40,'Category'),tod=['Morning','Afternoon','Evening','Anytime'].includes(t.tod)?t.tod:'Anytime';if(!Array.isArray(t.steps)||!t.steps.length||t.steps.length>50)throw bad('Template must have 1-50 steps');const steps=t.steps.map(s=>str(String(s??''),1,200,'Template step'));return{id,name,cat,tod,steps}}
function cleanItem(it){if(!it||typeof it!=='object'||Array.isArray(it))throw bad('Invalid item');if(JSON.stringify(it).length>20000)throw bad('An item is too large');
 for(const k of ['name','cat','note','rem','time','pri','date'])if(it[k]!=null){it[k]=String(it[k]).slice(0,500)}
 for(const k of ['amount','target','current'])if(it[k]!==undefined){if(it[k]===null||it[k]==='')throw bad(k+' must be a number');it[k]=+it[k];if(!Number.isFinite(it[k])||it[k]<0)throw bad(k+' must be a non-negative number')}
 if(it.steps!==undefined)it.steps=Array.isArray(it.steps)?it.steps.map(x=>String(x).slice(0,200)).slice(0,100):[];return it}
const ARR=['habits','savings','goals','expenses','tasks','routines'];
function validateData(d,u){if(!d||typeof d!=='object'||Array.isArray(d))throw bad('Invalid data');
 const o={};for(const k of ARR){if(!Array.isArray(d[k]))throw bad(k+' must be a list');if(d[k].length>5000)throw bad(k+' is too large');o[k]=d[k].map(cleanItem)}
 o.name=str(d.name??'',0,60,'name');o.budget=Math.max(0,+d.budget||0);if(!Number.isFinite(o.budget))throw bad('budget must be a number');o.rem=sanitizeRem(d.rem);o.theme=['auto','light','dark'].includes(d.theme)?d.theme:'auto';o.cur=['INR','USD','EUR','GBP'].includes(d.cur)?d.cur:'INR';
 o.dashboard=cleanDash(d.dashboard);
 o.customTemplates=Array.isArray(d.customTemplates)?d.customTemplates.map(cleanTemplate):[];
 const ep=effPlan(u),g=LIMITS[ep].goals,tc=LIMITS[ep].templates;
 if(o.goals.length>g)throw new HttpError(402,`Free plans are limited to ${g} goals. Upgrade for unlimited goals.`,'upgrade_required');
 if(o.customTemplates.length>tc)throw new HttpError(402,`${ep==='free'?'Free':'Pro'} plans are limited to ${tc} custom template${tc===1?'':'s'}. Upgrade for more.`,'upgrade_required');
 return o}
// ---- Stripe (REST, no SDK). Requires env credentials; otherwise endpoints return 501.
const stripeOn=()=>!!STRIPE_KEY;
const billingReady=()=>stripeOn()&&!!(PRICES.pro_monthly||PRICES.pro_yearly)&&!!(PRICES.premium_monthly||PRICES.premium_yearly);
async function stripe(p,params,method='POST'){const opts={method,headers:{Authorization:'Bearer '+STRIPE_KEY}};if(params&&method!=='GET'){opts.headers['Content-Type']='application/x-www-form-urlencoded';opts.body=new URLSearchParams(params)}const r=await fetch('https://api.stripe.com/v1'+p,opts);const j=await r.json();if(!r.ok)throw new HttpError(502,j.error?.message||'Payment provider error','stripe_error');return j}
const stripeWhSecret=()=>process.env.STRIPE_WEBHOOK_SECRET||STRIPE_WH;
function verifyStripe(raw,sig){const wh=stripeWhSecret();if(!wh)throw new HttpError(501,'Webhook secret not configured','not_configured');const p=Object.fromEntries((sig||'').split(',').map(x=>x.split('=')));if(!p.t||!p.v1)throw bad('Bad signature');
 const exp=crypto.createHmac('sha256',wh).update(p.t+'.'+raw).digest('hex'),a=Buffer.from(exp),b=Buffer.from(p.v1);if(a.length!==b.length||!crypto.timingSafeEqual(a,b)||Math.abs(Date.now()/1e3-p.t)>300)throw bad('Bad signature');return JSON.parse(raw)}
function planInfoFromSub(s){
 const item=s.items?.data?.[0];
 const id=item?.price?.id;
 const interval=item?.price?.recurring?.interval==='year'?'yearly':'monthly';
 if(!id)return{plan:null,interval};
 if([PRICES.pro_monthly,PRICES.pro_yearly].filter(Boolean).includes(id))return{plan:'pro',interval};
 if([PRICES.premium_monthly,PRICES.premium_yearly].filter(Boolean).includes(id))return{plan:'premium',interval};
 return{plan:null,interval};
}
function applySub(s){
 const u=q('SELECT * FROM users WHERE stripe_customer=?',s.customer);if(!u)return;
 if(s.status==='canceled'){
  run("UPDATE users SET plan='free',plan_status='canceled',stripe_sub=?,cancel_at_period_end=0 WHERE id=?",s.id||u.stripe_sub,u.id);
  return;
 }
 const info=planInfoFromSub(s),pl=info.plan||u.plan;
 const periodEnd=s.current_period_end?Number(s.current_period_end)*1000:u.current_period_end;
 const capEnd=s.cancel_at_period_end?1:0;
 run('UPDATE users SET plan=?,plan_status=?,stripe_sub=?,billing_interval=?,current_period_end=?,cancel_at_period_end=? WHERE id=?',pl,s.status||'active',s.id||u.stripe_sub,info.interval,periodEnd,capEnd,u.id);
}
// ---- routes
const R=[];const route=(m,p,fn,o={})=>R.push({m,re:new RegExp('^'+p.replace(/:(\w+)/g,'(?<$1>[^/]+)')+'$'),fn,...o});
const mkToken=(uid,kind,ttl)=>{const t=crypto.randomBytes(32).toString('base64url');run('DELETE FROM tokens WHERE user_id=? AND kind=?',uid,kind);run('INSERT INTO tokens VALUES(?,?,?,?,?)',sha(t),uid,kind,now()+ttl,now());return t};
const useToken=(t,kind)=>{const r=typeof t==='string'&&t.length<=100?q('SELECT * FROM tokens WHERE hash=? AND kind=?',sha(t),kind):null;if(!r||r.expires<now())throw new HttpError(400,'This link is invalid or has expired. Request a new one.','invalid_token');run('DELETE FROM tokens WHERE hash=?',r.hash);return r.user_id};
const recent=(uid,kind)=>{const r=q('SELECT created FROM tokens WHERE user_id=? AND kind=?',uid,kind);return r&&now()-r.created<60000};
async function sendVerify(u){if(!mail.enabled())return{sent:false,reason:'not_configured'};const m=mail.verifyEmail(u.name,`${APP_URL}/?verify=${mkToken(u.id,'verify',864e5)}`);return mail.send({to:u.email,...m})}
const mailInfo=s=>({emailSent:!!s.sent,emailReason:s.sent?null:s.reason,emailDev:mail.isConsole()});
route('POST','/api/register',async(req,res)=>{limit(req,'reg',10,36e5);const b=await body(req),email=str(b.email,3,254,'Email').toLowerCase(),pw=str(b.password,10,200,'Password'),name=str(b.name??'',0,60,'Name');
 if(!EMAIL.test(email))throw bad('Enter a valid email');if(q('SELECT 1 x FROM users WHERE email=?',email))throw new HttpError(409,'An account with that email already exists.','exists');
 const r=run('INSERT INTO users(email,name,pw,created) VALUES(?,?,?,?)',email,name,hashPw(pw),now());run('INSERT INTO app_data VALUES(?,?,?,?)',r.lastInsertRowid,'{}',0,now());
 newSession(res,r.lastInsertRowid);const nu=q('SELECT * FROM users WHERE id=?',r.lastInsertRowid);return{...pub(nu),...mailInfo(await sendVerify(nu))}},{auth:false});
route('POST','/api/login',async(req,res)=>{limit(req,'login',10,9e5);const b=await body(req),email=String(b.email||'').trim().toLowerCase(),u=q('SELECT * FROM users WHERE email=?',email);
 const ok=checkPw(String(b.password||''),u?u.pw:DUMMY);if(!u||!ok)throw new HttpError(401,'Incorrect email or password.','bad_credentials');newSession(res,u.id);return pub(u)},{auth:false});
route('POST','/api/logout',async(req,res)=>{const t=cookie(req);if(t)run('DELETE FROM sessions WHERE hash=?',sha(t));res.setHeader('Set-Cookie','df_sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return{ok:true}},{auth:false});
route('GET','/api/config',async()=>({emailConfigured:mail.enabled(),emailDev:mail.isConsole()}),{auth:false});
route('POST','/api/verify',async(req)=>{const b=await body(req);limit(req,'verify',20,36e5);run('UPDATE users SET email_verified=1 WHERE id=?',useToken(b.token,'verify'));return{ok:true}},{auth:false});
route('POST','/api/resend-verification',async(req,res,u)=>{limit(req,'resend',6,36e5);if(!mail.enabled())throw new HttpError(501,'Email isn’t configured on this server, so verification emails can’t be sent.','not_configured');if(u.email_verified)return{ok:true,alreadyVerified:true};
 if(recent(u.id,'verify'))throw new HttpError(429,'We just sent one. Please wait a minute before requesting another.','rate_limited');const s=await sendVerify(u);if(!s.sent)throw new HttpError(502,'We couldn’t send the email right now. Try again later.','email_failed');return{ok:true,...mailInfo(s)}});
route('POST','/api/forgot',async(req)=>{limit(req,'forgot',6,36e5);const b=await body(req),email=String(b.email||'').trim().toLowerCase();
 if(!mail.enabled())throw new HttpError(501,'Password reset by email isn’t available because email isn’t configured on this server. Please contact the administrator.','not_configured');
 const u=EMAIL.test(email)?q('SELECT * FROM users WHERE email=?',email):null;if(u&&!recent(u.id,'reset')){const m=mail.resetEmail(u.name,`${APP_URL}/?reset=${mkToken(u.id,'reset',36e5)}`);await mail.send({to:u.email,...m})}
 return{ok:true,message:'If an account exists for that email, a reset link is on its way. It expires in 1 hour.',emailDev:mail.isConsole()}},{auth:false});
route('POST','/api/reset',async(req)=>{limit(req,'reset',10,36e5);const b=await body(req),pw=str(b.password,10,200,'Password'),uid=useToken(b.token,'reset');
 run('UPDATE users SET pw=?,email_verified=1 WHERE id=?',hashPw(pw),uid);run('DELETE FROM sessions WHERE user_id=?',uid);run('DELETE FROM tokens WHERE user_id=?',uid);return{ok:true}},{auth:false});
route('GET','/api/me',async(req,res,u)=>pub(u));
route('PUT','/api/me',async(req,res,u)=>{const b=await body(req);if(b.name!==undefined)run('UPDATE users SET name=? WHERE id=?',str(b.name,0,60,'Name'),u.id);
 if(b.newPassword!==undefined){if(!checkPw(String(b.password||''),u.pw))throw new HttpError(403,'Current password is incorrect.','bad_credentials');run('UPDATE users SET pw=? WHERE id=?',hashPw(str(b.newPassword,10,200,'New password')),u.id);run('DELETE FROM sessions WHERE user_id=? AND hash!=?',u.id,sha(cookie(req)))}
 return pub(q('SELECT * FROM users WHERE id=?',u.id))});
route('DELETE','/api/me',async(req,res,u)=>{const b=await body(req);if(!checkPw(String(b.password||''),u.pw))throw new HttpError(403,'Password is incorrect.','bad_credentials');run('DELETE FROM users WHERE id=?',u.id);return{ok:true}});
route('GET','/api/data',async(req,res,u)=>{const r=q('SELECT json,rev FROM app_data WHERE user_id=?',u.id);return{data:JSON.parse(r.json),rev:r.rev}});
route('PUT','/api/data',async(req,res,u)=>{const b=await body(req,5e6),d=validateData(b.data,u),r=q('SELECT rev FROM app_data WHERE user_id=?',u.id);
 if(+b.rev!==r.rev)throw new HttpError(409,'Your data changed on another device. Reloading the latest copy.','conflict');
 run('UPDATE app_data SET json=?,rev=rev+1,updated=? WHERE user_id=?',JSON.stringify(d),now(),u.id);run('UPDATE users SET rem_email=?,tz=? WHERE id=?',d.rem.on&&d.rem.email?1:0,d.rem.tz,u.id);return{rev:r.rev+1}});
const jv=b=>({day:/^\d{4}-\d{2}-\d{2}$/.test(b.day)?b.day:(()=>{throw bad('Date must be YYYY-MM-DD')})(),title:str(b.title??'',0,120,'Title'),body:str(b.body,1,20000,'Entry'),mood:b.mood==null?null:Math.min(5,Math.max(1,Math.round(+b.mood)||3))});
route('GET','/api/journal',async(req,res,u)=>{need(u,'pro');needVerified(u);return all('SELECT id,day,title,body,mood FROM journal WHERE user_id=? ORDER BY day DESC,id DESC LIMIT 2000',u.id)});
route('POST','/api/journal',async(req,res,u)=>{need(u,'pro');needVerified(u);const v=jv(await body(req)),t=now(),r=run('INSERT INTO journal(user_id,day,title,body,mood,created,updated) VALUES(?,?,?,?,?,?,?)',u.id,v.day,v.title,v.body,v.mood,t,t);return{id:+r.lastInsertRowid,...v}});
route('PUT','/api/journal/:id',async(req,res,u,p)=>{need(u,'pro');needVerified(u);const v=jv(await body(req)),r=run('UPDATE journal SET day=?,title=?,body=?,mood=?,updated=? WHERE id=? AND user_id=?',v.day,v.title,v.body,v.mood,now(),+p.id,u.id);if(!r.changes)throw new HttpError(404,'Entry not found');return{id:+p.id,...v}});
route('DELETE','/api/journal/:id',async(req,res,u,p)=>{need(u,'pro');needVerified(u);const r=run('DELETE FROM journal WHERE id=? AND user_id=?',+p.id,u.id);if(!r.changes)throw new HttpError(404,'Entry not found');return{ok:true}});
route('GET','/api/plans',async()=>({plans:PLANS,billingConfigured:billingReady()}),{auth:false});
route('POST','/api/billing/checkout',async(req,res,u)=>{needVerified(u);const b=await body(req),plan=b.plan,interval=b.interval==='yearly'?'yearly':'monthly';if(!['pro','premium'].includes(plan))throw bad('Unknown plan');
 const priceId=PRICES[`${plan}_${interval}`];
 if(!stripeOn()||!priceId)throw new HttpError(501,'Payments are not configured on this server yet.','not_configured');
 let c=u.stripe_customer;if(!c){c=(await stripe('/customers',{email:u.email,'metadata[user_id]':String(u.id)})).id;run('UPDATE users SET stripe_customer=? WHERE id=?',c,u.id)}
 const s=await stripe('/checkout/sessions',{mode:'subscription',customer:c,'line_items[0][price]':priceId,'line_items[0][quantity]':1,'metadata[user_id]':String(u.id),'metadata[plan]':plan,'metadata[interval]':interval,success_url:APP_URL+'/#plans',cancel_url:APP_URL+'/#plans',client_reference_id:String(u.id)});return{url:s.url}});
route('POST','/api/billing/portal',async(req,res,u)=>{needVerified(u);if(!stripeOn())throw new HttpError(501,'Payments are not configured on this server yet.','not_configured');if(!u.stripe_customer)throw bad('No billing account yet');
 return{url:(await stripe('/billing_portal/sessions',{customer:u.stripe_customer,return_url:APP_URL+'/#plans'})).url}});
route('POST','/api/billing/cancel',async(req,res,u)=>{needVerified(u);if(!stripeOn())throw new HttpError(501,'Payments are not configured on this server yet.','not_configured');if(!u.stripe_sub)throw bad('No active subscription');
 const s=await stripe(`/subscriptions/${encodeURIComponent(u.stripe_sub)}`,{cancel_at_period_end:'true'});applySub(s);return pub(q('SELECT * FROM users WHERE id=?',u.id))});
route('GET','/api/export/:type',async(req,res,u,p)=>{needVerified(u);const url=new URL(req.url,'http://x'),fmt=url.searchParams.get('format')||'csv';
 if(!X.TYPES.includes(p.type))throw new HttpError(404,'Unknown export');if(!['csv','pdf'].includes(fmt))throw bad('Format must be csv or pdf');if(fmt==='pdf'||X.PRO_ONLY[p.type])need(u,'pro');limit(req,'export',30,36e5);
 const d=JSON.parse(q('SELECT json FROM app_data WHERE user_id=?',u.id).json); // always the signed-in user's own row
 for(const k of ARR)d[k]=Array.isArray(d[k])?d[k]:[];d.rem=sanitizeRem(d.rem);
 const journal=p.type==='journal'?all('SELECT day,title,body,mood FROM journal WHERE user_id=? ORDER BY day DESC,id DESC',u.id):[];
 const R=X.build(p.type,{d,journal,tz:d.rem.tz,now:new Date(),month:url.searchParams.get('month'),cur:d.cur||'INR'});
 return{raw:fmt==='csv'?Buffer.from(X.toCsv(R),'utf8'):X.toPdf(R),type:fmt==='csv'?'text/csv; charset=utf-8':'application/pdf',filename:`dailyflow-${p.type}-${A.fmtDay(new Date(),d.rem.tz)}.${fmt}`}});
// Plan changes happen ONLY here, from signature-verified Stripe events. The browser never sets a plan.
route('POST','/api/billing/webhook',async(req)=>{const raw=(await body(req,1e6,true)).toString('utf8'),ev=verifyStripe(raw,req.headers['stripe-signature']);
 if(q('SELECT 1 x FROM events WHERE id=?',ev.id))return{ok:true};run('INSERT INTO events VALUES(?,?)',ev.id,now());const o=ev.data.object;
 if(ev.type==='checkout.session.completed'&&o.mode==='subscription'){const u=q('SELECT * FROM users WHERE id=?',+o.client_reference_id);if(u&&!u.stripe_customer)run('UPDATE users SET stripe_customer=? WHERE id=?',o.customer,u.id)}
 if((ev.type==='invoice.paid'||ev.type==='invoice.payment_succeeded')&&o.customer){
  const u=q('SELECT * FROM users WHERE stripe_customer=?',o.customer);
  if(u){
   const periodEnd=o.lines?.data?.[0]?.period?.end?Number(o.lines.data[0].period.end)*1000:u.current_period_end;
   run("UPDATE users SET plan_status='active',current_period_end=? WHERE id=?",periodEnd,u.id);
  }
 }
 if(ev.type==='invoice.payment_failed'&&o.customer){const u=q('SELECT * FROM users WHERE stripe_customer=?',o.customer);if(u&&u.plan!=='free')run("UPDATE users SET plan_status='past_due' WHERE id=?",u.id)}
 if(['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted'].includes(ev.type))applySub(o);return{ok:true}},{auth:false});
// ---- server
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
const SEC={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'"};
const send=(res,s,o,h={})=>{const b=JSON.stringify(o);res.writeHead(s,{'Content-Type':'application/json','Cache-Control':'no-store',...SEC,...h,...(res.getHeader('Set-Cookie')?{'Set-Cookie':res.getHeader('Set-Cookie')}:{})});res.end(b)};
http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://x'),p=url.pathname;
 if(p.startsWith('/api/')){const r=R.find(r=>r.m===req.method&&r.re.test(p));if(!r){if(R.some(x=>x.re.test(p)))throw new HttpError(405,'Method not allowed');throw new HttpError(404,'Not found')}
  let u=null;if(r.auth!==false){u=authUser(req);if(!u)throw new HttpError(401,'Please sign in.','unauthenticated');
   if(req.method!=='GET'&&req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)throw new HttpError(403,'Cross-origin request blocked','csrf')}
  const out=await r.fn(req,res,u,r.re.exec(p).groups||{});
  if(out&&out.raw){res.writeHead(200,{'Content-Type':out.type,'Content-Disposition':`attachment; filename="${out.filename}"`,'Cache-Control':'no-store',...SEC});return res.end(out.raw)}
  return send(res,200,out)}
 if(req.method!=='GET')throw new HttpError(405,'Method not allowed');
 const f=path.join(__dirname,'public',p==='/'?'index.html':path.normalize(p).replace(/^(\.\.[\/\\])+/,''));if(!f.startsWith(path.join(__dirname,'public'))||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404,SEC);return res.end('Not found')}
 res.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream',...SEC});fs.createReadStream(f).pipe(res)}
catch(e){if(e instanceof HttpError)return send(res,e.s,{error:e.message,code:e.code});console.error(e);send(res,500,{error:'Something went wrong.',code:'server_error'})}}).listen(PORT,()=>console.log(`DailyFlow on ${APP_URL}${billingReady()?'':'  (payments NOT configured: set STRIPE_* env vars)'}`));
setInterval(()=>{run('DELETE FROM sessions WHERE expires<?',now());run('DELETE FROM tokens WHERE expires<?',now())},36e5).unref();
if(!process.env.DISABLE_SCHEDULER)setInterval(()=>REM.tick(db,{appUrl:APP_URL}).catch(e=>console.error('reminder tick',e)),60000).unref();
module.exports={db,REM};
