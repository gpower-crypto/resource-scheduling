// Screenshot-only harness. Runs against a fresh, local synthetic database and the real built app.
// No provider credentials, no external network, no mocked UI or API responses.
import {chromium} from '@playwright/test';
import {expect} from '@playwright/test';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const origin=process.env.APP_ORIGIN??'http://127.0.0.1:4173';
if(process.env.PORTFOLIO_CAPTURE!=='1'||process.env.NODE_ENV==='production'||!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!process.env.SEED_PASSWORD)throw Error('Explicit local synthetic capture required');
const output=resolve('test-results/portfolio');
await mkdir(output,{recursive:true});
const w='10000000-0000-4000-8000-000000000001',base='/api/v1/workspaces/'+w;
const rid=i=>'20000000-0000-4000-8000-'+String(i).padStart(12,'0');
const browser=await chromium.launch();
const ctx=await browser.newContext({baseURL:origin,viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
const ctxB=await browser.newContext({baseURL:origin,viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
const files=[];
async function login(page,email){await page.goto('/?date=2026-12-21&tz=Asia%2FSingapore');await page.getByLabel('Email').fill(email);await page.getByLabel('Password').fill(process.env.SEED_PASSWORD);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByRole('grid',{name:'Resource schedule'})).toBeVisible();}
async function capture(page,name,description){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(output,name+'.jpg'),type:'jpeg',quality:85,fullPage:true,animations:'disabled',caret:'hide'});const bytes=await readFile(resolve(output,name+'.jpg'));files.push({file:name+'.jpg',description,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,viewport:page.viewportSize()});console.log('CAPTURED '+name+' '+bytes.length+' bytes');}
async function draft(page,title,resource,start,end){await page.getByRole('button',{name:'+ New booking',exact:true}).click();const d=page.getByRole('dialog');await d.getByLabel('Title').fill(title);await d.getByLabel('Resource').selectOption({label:resource});await d.getByLabel('Start date and time').fill('2026-12-21T'+start);await d.getByLabel('End date and time').fill('2026-12-21T'+end);return d;}
async function save(page,dialog){const promise=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/bookings'));await dialog.getByRole('button',{name:'Save booking'}).click();return promise;}
try{
 const a=await ctx.newPage(),b=await ctxB.newPage();
 await login(a,'seed-admin@example.invalid');
 const me=(await (await a.request.get('/api/v1/me')).json());expect(me.user.id).toBe('seed-admin');
 // Populate illustrative bookings through authenticated API; no DOM mutation or injected data.
 const demo=[[1,'Campaign shoot','11:00','12:30'],[2,'Portrait session','09:00','10:30'],[2,'Brand film','12:00','14:00'],[3,'Location kit','08:30','10:30'],[3,'Interview kit','12:00','13:30'],[4,'Rough cut','09:30','11:30'],[4,'Colour grade','13:00','14:30'],[5,'Creative review','09:00','10:00'],[5,'Client approval','11:00','12:30']];
 for(const [resourceId,title,start,end] of demo){const response=await a.request.post(base+'/bookings',{headers:{Origin:origin,'X-CSRF-Token':me.csrfToken,'Idempotency-Key':randomUUID()},data:{id:randomUUID(),resourceId:rid(resourceId),title,zone:'Asia/Singapore',start:{local:'2026-12-21T'+start},end:{local:'2026-12-21T'+end}}});expect(response.status(),await response.text()).toBe(201);}
 await a.reload();await expect(a.locator('[data-drag=move]').filter({hasText:'Product photography'})).toBeVisible();
 await expect(a.locator('[data-drag=move]').filter({hasText:'Campaign shoot'})).toBeVisible();
 await a.locator('.timeline-scroll').evaluate(el=>{el.scrollLeft=8*60*1.6;});await capture(a,'01-schedule','Day timeline populated through authenticated booking API');
 await a.locator('[data-drag=move]').filter({hasText:'Product photography'}).click();await expect(a.getByRole('heading',{name:'Product photography'})).toBeVisible();
 await capture(a,'02-inspector','Selected booking, interval, version and audit history');
 await a.getByRole('button',{name:'Move',exact:true}).click();const editor=a.getByRole('dialog');await expect(editor).toBeVisible();await capture(a,'03-editor','Keyboard-operable move editor with date, resource and timezone fields');await a.keyboard.press('Escape');
 await login(b,'seed-scheduler@example.invalid');const da=await draft(a,'Equipment pickup','Camera kit','14:00','15:00'),db=await draft(b,'Second pickup','Camera kit','14:00','15:00');
 expect((await save(a,da)).status()).toBe(201);expect((await save(b,db)).status()).toBe(409);await expect(b.getByRole('heading',{name:'Booking could not be saved'})).toBeVisible();await expect(db.getByLabel('Title')).toHaveValue('Second pickup');
 await capture(b,'04-conflict','Actual 409 response from a second authenticated session; rejected draft retained');
 await b.keyboard.press('Escape');
 await a.getByRole('button',{name:'Calendar sync'}).click();await expect(a.getByRole('heading',{name:'Calendar synchronization'})).toBeVisible();await expect(a.getByText('Not configured · local availability only').first()).toBeVisible();await capture(a,'05-sync','Calendar status and admin configuration; no live account connected');
 await a.getByRole('button',{name:'Resources',exact:true}).click();await expect(a.getByRole('heading',{name:'Resources',exact:true})).toBeVisible();await capture(a,'06-resources','Administrator resource management');
 await a.getByRole('button',{name:'Schedule',exact:true}).click();await a.setViewportSize({width:390,height:844});await a.getByRole('button',{name:'Agenda',exact:true}).click();await expect(a.getByRole('button',{name:'Timeline',exact:true})).toBeVisible();await capture(a,'07-mobile','Responsive agenda with real seeded bookings');
 await writeFile(resolve(output,'manifest.json'),JSON.stringify({commit:process.env.GITHUB_SHA??'local',run:process.env.GITHUB_RUN_ID??'local',browser:browser.version(),source:'Actual Chromium screenshots of built React app, real Fastify API and PostgreSQL; synthetic bookings created through authenticated API; no mocked responses.',files},null,2)+'\n');
}finally{await ctx.close();await ctxB.close();await browser.close();}
