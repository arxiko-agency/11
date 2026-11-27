// Behaviour when NO email provider is configured: nothing may pretend to send. Run: node tests/api_noemail.test.js
delete process.env.EMAIL_PROVIDER;process.env.DB_PATH=':memory:';process.env.PORT='3334';process.env.DISABLE_SCHEDULER='1';process.env.NODE_ENV='test';
const {db}=require('../server.js');const B='http://localhost:3334';let pass=0,fail=0;const ok=(n,c,d='')=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':'  '+d))};
(async()=>{await new Promise(r=>setTimeout(r,300));let c='';const f=async(m,p,b)=>{const r=await fetch(B+p,{method:m,headers:{'Content-Type':'application/json',Cookie:c},body:b?JSON.stringify(b):undefined});const sc=r.headers.getSetCookie();if(sc.length)c=sc[0].split(';')[0];return{s:r.status,j:await r.json().catch(()=>null)}};
 let r=await f('GET','/api/config');ok('config reports email not configured',r.j.emailConfigured===false);
 r=await f('POST','/api/register',{email:'n@x.com',password:'longpassword1'});ok('register works but reports no email sent',r.s===200&&r.j.emailSent===false&&r.j.verificationRequired===false&&r.j.emailReason==='not_configured');
 r=await f('POST','/api/forgot',{email:'n@x.com'});ok('forgot password is honest: 501 not_configured',r.s===501&&r.j.code==='not_configured');
 r=await f('POST','/api/resend-verification',{});ok('resend verification: 501',r.s===501);
 db.prepare("update users set plan='pro',plan_status='active'").run();
 r=await f('GET','/api/journal');ok('no verification gate when email is unavailable (otherwise users would be locked out)',r.s===200);
 r=await f('GET','/api/export/goals?format=csv');ok('exports still work',r.s===200);
 console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0)})();
