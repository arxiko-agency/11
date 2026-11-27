# Browser tests for verification, password reset, reminders, notifications, exports.
# Server must run with: EMAIL_PROVIDER=console DB_PATH=<fresh> PORT=3444 node server.js > /tmp/srv3.log
import re,sys,datetime
from playwright.sync_api import sync_playwright
B='http://localhost:3444';LOG='/tmp/srv3.log';n=0;bad=0
def ok(name,c,d=''):
    global n,bad;n+=1;bad+=0 if c else 1;print(('PASS ' if c else 'FAIL ')+name,'' if c else d)
def link(k):
    t=open(LOG).read();m=re.findall(r'\?'+k+r'=([\w-]+)',t);return m[-1] if m else None
with sync_playwright() as p:
    br=p.chromium.launch();ctx=br.new_context(viewport={'width':1280,'height':900},accept_downloads=True,permissions=['notifications'],timezone_id='Asia/Kolkata')
    ctx.add_init_script("window.__n=[];const N=window.Notification;window.Notification=function(t,o){window.__n.push([t,o&&o.body]);};window.Notification.permission='granted';window.Notification.requestPermission=async()=>'granted';")
    pg=ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(B);pg.click('[data-a=amode][data-v=up]');pg.fill('#an','Tess');pg.fill('#ae','t@x.com');pg.fill('#ap','longpassword1');pg.click('#af button[type=submit]');pg.wait_for_selector('.banner')
    print('BANNERS',pg.locator('.banner').all_inner_texts());ok('verification banner shown after signup','Confirm your email' in pg.locator('.banner').all_inner_texts().__str__())
    ok('flash says link was sent (dev mode noted honestly)','Dev mode' in pg.locator('.banner').first.inner_text())
    pg.click('.side [data-a=go][data-v=settings]');pg.click('[data-a=exp][data-t=goals][data-f=csv]');pg.wait_for_timeout(500)
    ok('export blocked while unverified (error dialog)','verify your email' in pg.locator('dialog').inner_text().lower());pg.click('dialog >> text=OK')
    v=link('verify');ok('verify link in server log',bool(v))
    pg.goto(B+'/?verify='+v);pg.wait_for_selector('h1');ok('link verifies and URL token is stripped','verify=' not in pg.url and 'Email confirmed' in pg.locator('.banner').first.inner_text())
    pg.click('[data-a=flashx]');ok('no verification banner once verified',pg.locator('.banner').count()==0)
    pg.goto(B+'/?verify='+v);pg.wait_for_selector('h1');ok('reused link shows an error','invalid or has expired' in pg.locator('.banner').first.inner_text())
    # habit with a reminder time 1 minute ago (IST)
    now=datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=5,minutes=29)
    pg.click('.side [data-a=go][data-v=habits]');pg.click('button.btn.pri:has-text("Habit")');pg.fill('#f0','Stretch');pg.fill('#f2',now.strftime('%H:%M'));pg.click('#ok');pg.wait_for_timeout(300)
    pg.click('.side [data-a=go][data-v=settings]');ok('reminders card + timezone shown',('Asia/Kolkata' in pg.locator('#remcard').inner_text() or 'Asia/Calcutta' in pg.locator('#remcard').inner_text()))
    ok('email reminders available (provider configured)',pg.locator('[data-r=email]').is_enabled())
    pg.check('[data-r=browser]');pg.check('[data-r=on]');pg.wait_for_timeout(300)
    pg.fill('[data-rk=planner][data-f=time]','09:15');pg.dispatch_event('[data-rk=planner][data-f=time]','change');pg.wait_for_timeout(1200)
    ok('browser notification dispatched',any('Time for: Stretch' in x[0] for x in pg.evaluate('window.__n')),str(pg.evaluate('window.__n')))
    pg.reload();pg.wait_for_selector('h1');pg.wait_for_timeout(600)
    pg.click('.side [data-a=go][data-v=settings]');ok('reminder prefs persisted (on, custom time)',pg.locator('[data-r=on]').is_checked() and pg.locator('[data-rk=planner][data-f=time]').input_value()=='09:15')
    ok('habit reminder fired -> bell badge',pg.locator('.bell .bdg').first.is_visible())
    pg.locator('.bell').first.click();ok('bell lists notification','Time for: Stretch' in pg.locator('dialog').inner_text());pg.click('dialog >> text=Close')
    ok('badge cleared after reading',pg.locator('.bell .bdg').count()==0)
    pg.click('[data-a=rtest]');pg.wait_for_timeout(200);ok('test notification works',pg.locator('.bell .bdg').first.is_visible())
    # exports
    with pg.expect_download() as d:pg.click('[data-a=exp][data-t=habits][data-f=csv]')
    dl=d.value;ok('CSV download filename',re.match(r'dailyflow-habits-\d{4}-\d\d-\d\d\.csv',dl.suggested_filename) is not None,dl.suggested_filename)
    path=dl.path();ok('CSV file content has header','habit,category,date,completed' in open(path,encoding='utf-8-sig').read())
    pg.click('[data-a=exp][data-t=goals][data-f=pdf]');ok('PDF export upsell on free plan','Pro feature' in pg.locator('dialog').inner_text());pg.click('dialog >> text=Not now')
    pg.screenshot(path='/tmp/settings_full.png',full_page=True)
    # sign out, forgot password
    pg.click('.side [data-a=go][data-v=plans]');pg.wait_for_selector('[data-a=logout]');pg.click('[data-a=logout]');pg.wait_for_selector('#af')
    pg.click('[data-a=amode][data-v=forgot]');pg.fill('#ae','t@x.com');pg.click('#af button[type=submit]');pg.wait_for_selector('.tip')
    ok('forgot: neutral confirmation shown','reset link is on its way' in pg.locator('.tip').inner_text())
    r=link('reset');ok('reset link emailed',bool(r))
    pg.goto(B+'/?reset='+r);pg.wait_for_selector('#ap2');ok('reset form shown, token stripped from URL','reset=' not in pg.url)
    pg.fill('#ap','newpassword123');pg.fill('#ap2','different12345');pg.click('#af button[type=submit]');pg.wait_for_timeout(300);ok('mismatch error','don’t match' in pg.locator('#aerr').inner_text())
    pg.fill('#ap','newpassword123');pg.fill('#ap2','newpassword123');pg.click('#af button[type=submit]');pg.wait_for_selector('.tip');ok('password updated message','Password updated' in pg.locator('.tip').inner_text())
    pg.fill('#ae','t@x.com');pg.fill('#ap','longpassword1');pg.click('#af button[type=submit]');pg.wait_for_timeout(400);ok('old password rejected','Incorrect' in pg.locator('#aerr').inner_text())
    pg.fill('#ap','newpassword123');pg.click('#af button[type=submit]');pg.wait_for_selector('h1:has-text("Tess")');ok('login with new password',True)
    ok('no page errors',not errs,str(errs))
    # mobile
    m=br.new_context(viewport={'width':375,'height':740},storage_state=ctx.storage_state(),timezone_id='Asia/Kolkata').new_page();m.goto(B+'/#settings');m.wait_for_selector('#remcard')
    ok('mobile settings: no horizontal scroll',m.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
    m.locator('#remcard').scroll_into_view_if_needed();m.screenshot(path='/tmp/m_set.png')
    br.close()
print(n-bad,'/',n);sys.exit(1 if bad else 0)
