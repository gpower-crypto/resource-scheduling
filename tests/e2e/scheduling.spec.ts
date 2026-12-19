import {test,expect,type Page} from '@playwright/test';import AxeBuilder from '@axe-core/playwright';
async function login(page:Page,email='seed-admin@example.invalid'){await page.goto('/?date=2026-12-21&tz=Asia%2FSingapore');await page.getByLabel('Email').fill(email);await page.getByLabel('Password').fill(process.env.SEED_PASSWORD!);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByRole('heading',{name:'Resource schedule'})).toBeVisible();await expect(page.getByRole('grid',{name:'Resource schedule'})).toBeVisible();}
test('API-connected create, inspect, keyboard edit, resize and cancel',async({page})=>{
 await login(page);await page.getByRole('button',{name:'+ New booking',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
 await dialog.getByLabel('Title').fill('Browser booking');await dialog.getByLabel('Resource').selectOption({label:'Studio B'});await dialog.getByLabel('Start date and time').fill('2026-12-21T14:00');await dialog.getByLabel('End date and time').fill('2026-12-21T15:00');
 await dialog.getByRole('button',{name:'Save booking'}).click();await expect(page.getByRole('heading',{name:'Browser booking'})).toBeVisible();
 await page.getByRole('button',{name:'Move',exact:true}).click();await dialog.getByRole('button',{name:'Later 15 min'}).focus();await page.keyboard.press('Enter');await dialog.getByRole('button',{name:'Save booking'}).click();await expect(page.getByText('Confirmed · version 2')).toBeVisible();
 await page.getByRole('button',{name:'Resize',exact:true}).click();await dialog.getByRole('button',{name:'end +15 min'}).click();await dialog.getByRole('button',{name:'Save booking'}).click();await expect(page.getByText('Confirmed · version 3')).toBeVisible();
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Cancel booking',exact:true}).click();await expect(page.getByRole('status')).toContainText('Booking cancelled');
 await page.getByRole('button',{name:'Calendar sync'}).click();await expect(page.getByRole('heading',{name:'Calendar synchronization'})).toBeVisible();
});
test('keyboard grid, DST ambiguous form and responsive agenda',async({page})=>{
 await login(page);await page.locator('[data-grid-focus=true]').focus();await page.keyboard.press('ArrowRight');await expect(page.locator('[data-grid-focus=true]')).toBeFocused();
 await page.getByRole('button',{name:'+ New booking',exact:true}).click();const d=page.getByRole('dialog');await d.getByLabel('Time zone',{exact:true}).selectOption('America/New_York');await d.getByLabel('Start date and time').fill('2026-11-01T01:30');await d.getByLabel('End date and time').fill('2026-11-01T02:30');await expect(d.getByLabel('Which occurrence?')).toBeVisible();await d.getByLabel('Which occurrence?').selectOption('-05:00');await expect(d.getByText('Elapsed duration: 60 minutes')).toBeVisible();await page.keyboard.press('Escape');await expect(d).not.toBeVisible();
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Agenda',exact:true}).click();await expect(page.getByRole('button',{name:'Timeline',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('two clients receive authoritative conflict and retain draft',async({browser})=>{
 const a=await browser.newPage(),b=await browser.newPage();try{await Promise.all([login(a),login(b,'seed-scheduler@example.invalid')]);for(const [p,title] of [[a,'Client A'],[b,'Client B']] as const){await p.getByRole('button',{name:'+ New booking',exact:true}).click();const d=p.getByRole('dialog');await d.getByLabel('Title').fill(title);await d.getByLabel('Resource').selectOption({label:'Camera kit'});await d.getByLabel('Start date and time').fill('2026-12-21T16:00');await d.getByLabel('End date and time').fill('2026-12-21T17:00');}await a.getByRole('dialog').getByRole('button',{name:'Save booking'}).click();await expect(a.getByRole('heading',{name:'Client A'})).toBeVisible();await b.getByRole('dialog').getByRole('button',{name:'Save booking'}).click();await expect(b.getByRole('heading',{name:'Booking could not be saved'})).toBeVisible();await expect(b.getByRole('dialog').getByLabel('Title')).toHaveValue('Client B');const axe=await new AxeBuilder({page:b}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();expect(axe.violations.map(x=>({id:x.id,nodes:x.nodes.map(n=>n.target)}))).toEqual([]);}finally{await a.close();await b.close();}
});
test('axe scan authenticated scheduling screen',async({page})=>{await login(page);const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();expect(results.violations.map(x=>({id:x.id,nodes:x.nodes.map(n=>n.target)}))).toEqual([]);});

test('real timeline pointer move and resize persisted through API',async({page})=>{
 await login(page);const bar=page.locator('[data-drag=move]').filter({hasText:'Product photography'});await expect(bar).toBeVisible();
 const box=await bar.boundingBox();if(!box)throw Error('booking bar absent');
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+96,box.y+box.height/2,{steps:10});await page.mouse.up();
 await expect(page.getByRole('heading',{name:'Product photography'})).toBeVisible();await expect(page.getByText('Confirmed · version 2')).toBeVisible();
 const resize=page.locator('[data-drag=resizeEnd][data-id="30000000-0000-4000-8000-000000000001"]');const h=await resize.boundingBox();if(!h)throw Error('resize absent');
 await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(h.x+h.width/2+24,h.y+h.height/2,{steps:6});await page.mouse.up();await expect(page.getByText('Confirmed · version 3')).toBeVisible();
});

test('committed create with lost response survives reload and reconciles receipt',async({page})=>{
 await login(page);
 const path='**/api/v1/workspaces/*/bookings';
 let committedId='',intercepted=0;
 await page.route(path,async route=>{if(route.request().method()!=='POST'){await route.continue();return;}const r=await route.fetch();expect(r.status()).toBe(201);committedId=(await r.json()).booking.id;intercepted++;await route.abort('failed');});
 await page.getByRole('button',{name:'+ New booking',exact:true}).click();const d=page.getByRole('dialog');
 await d.getByLabel('Title').fill('Receipt recovered browser');await d.getByLabel('Resource').selectOption({label:'Studio B'});await d.getByLabel('Start date and time').fill('2026-12-21T18:00');await d.getByLabel('End date and time').fill('2026-12-21T19:00');await d.getByRole('button',{name:'Save booking'}).click();
 await expect(page.getByText('Checking save outcome.',{exact:false})).toBeVisible();expect(intercepted).toBe(1);
 await page.unroute(path);page.on('dialog',dialog=>dialog.accept());await page.reload();await expect(page.getByRole('grid',{name:'Resource schedule'})).toBeVisible();await expect(page.getByRole('heading',{name:'Receipt recovered browser'})).toBeVisible({timeout:15000});
 expect(await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('scheduling-pending:')).length)).toBe(0);
 const response=await page.request.get('/api/v1/workspaces/10000000-0000-4000-8000-000000000001/bookings/'+committedId);expect(response.ok()).toBe(true);expect((await response.json()).version).toBe('1');
});
test('resource creation and synchronization status through authenticated UI',async({page})=>{
 await login(page);await page.getByRole('button',{name:'Resources',exact:true}).click();const form=page.locator('form.resource-form');await form.getByLabel('Name').fill('Accessibility room');await form.getByLabel('Group').fill('Test group');await form.getByRole('button',{name:'Save resource'}).click();await expect(page.getByText('Accessibility room',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Calendar sync'}).click();await expect(page.getByRole('heading',{name:'Configure inbound calendar mapping'})).toBeVisible();await expect(page.getByRole('button',{name:'Save mapping'})).toBeDisabled();await expect(page.getByText('Not configured · local availability only').first()).toBeVisible();
});
test('authorization failure clears stale workspace content',async({page})=>{
 await login(page);await page.route('**/schedule?*',r=>r.fulfill({status:404,contentType:'application/problem+json',body:JSON.stringify({requestId:'test',code:'NOT_FOUND',message:'Workspace not found.'})}));await page.getByRole('button',{name:'Next day'}).click();await expect(page.getByRole('heading',{name:'Workspace access changed'})).toBeVisible();await expect(page.getByRole('grid')).toHaveCount(0);
});

test('pointer creation preview, Escape, and single persisted creation',async({page})=>{
 await login(page);const time=Date.parse('2026-12-21T02:00:00Z');const resource='20000000-0000-4000-8000-000000000005';const target=page.locator('[data-resource="'+resource+'"][data-instant="'+time+'"]');await expect(target).toBeVisible();await target.scrollIntoViewIfNeeded();const box=await target.boundingBox();if(!box)throw Error('grid slot missing');let posts=0;page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/bookings'))posts++;});
 const x=box.x+box.width/2,y=box.y+box.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+96,y,{steps:10});await expect(page.locator('.drag-ghost')).toBeVisible();expect(posts).toBe(0);await page.keyboard.press('Escape');await page.mouse.up();expect(posts).toBe(0);await expect(page.locator('.drag-ghost')).not.toBeVisible();
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+96,y,{steps:10});await page.mouse.up();const d=page.getByRole('dialog');await expect(d).toBeVisible();await d.getByLabel('Title').fill('Pointer created');await d.getByRole('button',{name:'Save booking'}).click();await expect(page.getByRole('heading',{name:'Pointer created'})).toBeVisible();expect(posts).toBe(1);
});
test('axe scans login, editor, inspector, synchronization and mobile agenda',async({page})=>{
 const scan=async(label:string)=>{const r=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();expect(r.violations.map(x=>({id:x.id,nodes:x.nodes.map(n=>n.target)})),label).toEqual([]);};
 await page.goto('/');await expect(page.getByLabel('Email')).toBeVisible();await scan('login');await login(page);
 await page.getByRole('button',{name:'+ New booking',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();await scan('editor');await page.keyboard.press('Escape');
 await page.locator('[data-drag=move]').filter({hasText:'Product photography'}).click();await expect(page.getByRole('heading',{name:'Product photography'})).toBeVisible();await scan('inspector');
 await page.getByRole('button',{name:'Calendar sync'}).click();await expect(page.getByRole('heading',{name:'Calendar synchronization'})).toBeVisible();await scan('sync');
 await page.getByRole('button',{name:'Schedule',exact:true}).click();await page.setViewportSize({width:320,height:800});await page.getByRole('button',{name:'Agenda',exact:true}).click();await scan('mobile agenda');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
