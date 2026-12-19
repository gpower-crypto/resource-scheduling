"""Standalone Chromium/Playwright pointer adapter checks; not application E2E."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
html = (root / 'tests/browser/pointer-fixture.html').read_text()
markup, script = html.split('<script type="module">', 1)
script = script.split('</script>', 1)[0]
script = script.split('\n', 2)[2]  # remove blank line and module import only
source = (root / 'apps/web/src/schedule/core/pointer-controller.mjs').read_text()
source = source.replace('export function installPointerController', 'function installPointerController', 1)
# No network or web server; use a fresh in-memory document for each test.
checks = []
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1000, 'height': 700})
    def reset():
        page.set_content(markup + '</html>')
        page.evaluate('() => { if(window.dispose) window.dispose(); window.events=[]; window.ready=false; }')
        page.evaluate('() => { ' + source + '\n' + script + '\n }')
        page.wait_for_function('window.ready === true')
        page.locator('#move').focus()
    def events(): return page.evaluate('window.events')
    def point(selector):
        b = page.locator(selector).bounding_box(); return b['x']+b['width']/2, b['y']+b['height']/2
    def drag(selector, dx, dy):
        x,y=point(selector); page.mouse.move(x,y); page.mouse.down(); page.mouse.move(x+dx,y+dy,steps=8); page.mouse.up()
    def kinds(): return [e[0] for e in events()]
    reset(); drag('#move', 2, 1); assert 'commit' not in kinds() and 'preview' not in kinds() and ['click','move'] in events(); checks.append('activation threshold prevents accidental mutation')
    reset(); drag('#move', 130, 25); assert kinds().count('commit')==1 and events()[-1][1]=='move'; assert page.evaluate('document.activeElement.id')=='move'; checks.append('mouse move commits once and restores focus')
    reset(); drag('#resize', 80, 0); assert kinds().count('commit')==1 and events()[-1][1]=='resize'; assert page.evaluate('document.activeElement.id')=='resize'; checks.append('resize handle has distinct intent and focus')
    reset(); x,y=point('#move'); page.mouse.move(x,y); page.mouse.down(); page.mouse.move(x+100,y+10,steps=6); page.keyboard.press('Escape'); page.mouse.up(); assert 'commit' not in kinds() and ['finish','move','escape'] in events(); assert page.evaluate('document.activeElement.id')=='move'; checks.append('Escape cancels active preview and restores focus')
    reset(); x,y=point('#move'); page.mouse.move(x,y); page.mouse.down(); page.mouse.move(x+70,y+450,steps=6); page.mouse.up(); assert 'commit' not in kinds() and ['finish','move','invalid'] in events(); checks.append('invalid drop does not commit')
    reset(); x,y=point('#move'); edge=page.locator('#port').bounding_box(); page.mouse.move(x,y); page.mouse.down(); page.mouse.move(edge['x']+edge['width']-8,y,steps=8); page.wait_for_function('document.querySelector("#port").scrollLeft > 100'); page.mouse.up(); assert kinds().count('commit')==1 and events()[-1][2]['scrollLeft']>100; checks.append('edge autoscroll updates geometry before commit')
    reset(); x,y=point('#move'); page.mouse.move(x,y); page.mouse.down(); page.mouse.move(x+75,y+15,steps=6); page.evaluate('window.dispose()'); page.mouse.up(); assert 'commit' not in kinds() and ['finish','move','dispose'] in events(); checks.append('unmount cleanup cancels pending interaction')
    print('Chromium',browser.version)
    for check in checks: print('PASS',check)
    print(f'{len(checks)} standalone browser checks passed')
    browser.close()
