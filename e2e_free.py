import re,sys,json
from playwright.sync_api import sync_playwright
B='http://localhost:3222';res=[];errs=[]
def ok(n,c,d=''):res.append((n,bool(c)));print(('PASS' if c else 'FAIL'),n,d)
with sync_playwright() as p:
    br=p.chromium.launch();ctx=br.new_context(viewport={'width':1280,'height':900});pg=ctx.new_page()
    pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
    pg.goto(B);pg.wait_for_selector('#af')
    ok('auth screen shown, no nav',pg.locator('.side').is_hidden())
    pg.fill('#ae','bad');pg.fill('#ap','longpassword1');pg.click('#af button[type=submit]');pg.wait_for_timeout(300)
    ok('login error state',pg.locator('#aerr').inner_text()!='',pg.locator('#aerr').inner_text())
    pg.click('[data-a=amode][data-v=up]');pg.fill('#an','Tester');pg.fill('#ae','t@x.com');pg.fill('#ap','longpassword1');pg.click('#af button[type=submit]')
    pg.wait_for_selector('h1:has-text("Tester")');ok('register -> dashboard greets user',True)
    ok('side shows plan',  'FREE' in pg.locator('.foot').inner_text())
    # habit
    pg.click('button.btn.pri:has-text("Habit")');pg.fill('#f0','Read');pg.click('#ok');pg.wait_for_timeout(200)
    pg.click('button.chk[data-a=tog]');pg.wait_for_timeout(1500)
    ok('habit created+completed',pg.locator('button.chk.on[data-a=tog]').count()==1)
    ok('saved indicator','Saved' in pg.locator('.foot').inner_text(),pg.locator('.foot').inner_text())
    # task
    pg.click('[data-a=go][data-v=planner]');pg.click('button.btn.pri:has-text("Task")');pg.fill('#f0','Call mum');pg.click('#ok');pg.wait_for_timeout(200)
    pg.click('button.chk[data-a=tgt]');ok('task completed',pg.locator('button.chk.on[data-a=tgt]').count()==1)
    # goals + limit
    pg.click('[data-a=go][data-v=goals]')
    for i in range(3):
        pg.click('button.btn.pri:has-text("Goal")');pg.fill('#f0',f'G{i}');pg.fill('#f1','1000');pg.click('#ok');pg.wait_for_timeout(150)
    pg.click('button.btn.pri:has-text("Goal")');ok('4th goal -> upsell dialog','Goal limit' in pg.locator('dialog').inner_text())
    pg.click('dialog >> text=Not now')
    # money calc
    pg.click('[data-a=go][data-v=money]');pg.click('button.btn.pri:has-text("Savings")');pg.fill('#f0','500');pg.click('#ok')
    pg.click('button.btn:has-text("Expense")');pg.fill('#f0','200');pg.fill('#f1','Food');pg.click('#ok');pg.wait_for_timeout(200)
    t=pg.locator('#main').inner_text();ok('net = 300',re.search(r'Net this month\s*₹300',t) is not None)
    # locked views
    pg.click('[data-a=go][data-v=insights]');pg.wait_for_timeout(300);ok('insights locked on free','Pro feature' in pg.locator('#main').inner_text())
    pg.click('[data-a=go][data-v=journal]');ok('journal locked on free','Pro feature' in pg.locator('#main').inner_text())
    # calendar
    pg.click('[data-a=go][data-v=calendar]');pg.locator('.cd.tdy').click();ok('calendar day detail','Habits: 1 of 1' in pg.locator('#main').inner_text())
    # plans
    pg.click('[data-a=go][data-v=plans]');pg.wait_for_selector('text=Current plan');ok('plans: upgrade disabled when unconfigured',pg.locator('[data-a=upg]').first.is_disabled())
    # persistence: reload
    pg.reload();pg.wait_for_selector('h1');ok('persistence after reload',pg.locator('[data-a=go][data-v=goals]').count()>0)
    pg.click('[data-a=go][data-v=goals]');pg.wait_for_timeout(400);ok('3 goals persisted',pg.locator('.gc').count()==3)
    # second device sync/conflict
    pg2=ctx.new_page();pg2.goto(B+'/#habits');pg2.wait_for_selector('h1');pg2.click('button.btn.pri:has-text("Habit")');pg2.fill('#f0','Device2 habit');pg2.click('#ok');pg2.wait_for_timeout(1500)
    pg.click('[data-a=go][data-v=habits]');pg.click('button.btn.pri:has-text("Habit")');pg.fill('#f0','Stale');pg.click('#ok');pg.wait_for_timeout(1500)
    ok('conflict dialog on stale device','Updated from another device' in pg.locator('dialog').inner_text() if pg.locator('dialog[open]').count() else False)
    pg.click('dialog >> text=OK');ok('latest copy loaded after conflict','Device2 habit' in pg.locator('#main').inner_text())
    # mobile
    pg3=br.new_context(viewport={'width':375,'height':740}).new_page();pg3.goto(B);pg3.wait_for_selector('#af')
    ok('mobile: no horizontal scroll (auth)',pg3.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    pg3.screenshot(path='/tmp/m_auth.png')
    mc=pg.context.browser.new_context(viewport={'width':375,'height':740},storage_state=ctx.storage_state());m=mc.new_page();m.goto(B);m.wait_for_selector('h1')
    for v in ['overview','habits','planner','calendar','money','plans','settings']:
        m.evaluate(f"location.hash='{v}'");m.wait_for_timeout(250)
        ok(f'mobile no h-scroll: {v}',m.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
    ok('mobile tab bar visible',m.locator('.tabs').is_visible())
    m.evaluate("location.hash='calendar'");m.wait_for_timeout(300);m.screenshot(path='/tmp/m_cal.png')
    m.evaluate("location.hash='overview'");m.wait_for_timeout(1200);m.screenshot(path='/tmp/m_home.png')
    # logout
    pg.click('[data-a=go][data-v=plans]');pg.click('[data-a=logout]');pg.wait_for_selector('#af');ok('logout',True)
    pg.goto(B);pg.wait_for_selector('#af');ok('session cleared',True)
    real=[e for e in errs if 'ERR_NAME_NOT_RESOLVED' not in e and '401' not in e and '409' not in e];ok('no JS errors (ignoring offline Google Fonts + expected 401s)',not real,str(real[:3]))
    br.close()
print(sum(1 for _,c in res if c),'/',len(res))
