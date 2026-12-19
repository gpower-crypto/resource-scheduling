import {test,expect} from '@playwright/test';import {writeFile,mkdir} from 'node:fs/promises';import os from 'node:os';
test('API-connected virtualized vs full rendering comparison',async({page,browser})=>{
 test.setTimeout(240000);
 test.skip(process.env.PERF_SEED!=='1','Separate explicit performance fixture run');
 await page.goto('/?date=2026-12-21&tz=Asia%2FSingapore&view=3');await page.getByLabel('Email').fill('seed-admin@example.invalid');await page.getByLabel('Password').fill(process.env.SEED_PASSWORD!);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByRole('heading',{name:'Resource schedule'})).toBeVisible();
 const samples:any[]=[];
 for(const [w,count,total] of [['10000000-0000-4000-8000-000000000003',100,3000],['10000000-0000-4000-8000-000000000004',200,8000]] as const){
  for(const mode of ['virtual','full']){
   for(let trial=0;trial<6;trial++){
    const url='/w/'+w+'/schedule?date=2026-12-21&tz=Asia%2FSingapore&view=3'+(mode==='full'?'&render=full':'');
    const t=Date.now();const responsePromise=page.waitForResponse(r=>r.url().includes('/workspaces/'+w+'/schedule?')&&r.status()===200);
    await page.goto(url);const response=await responsePromise;const body=await response.json();expect(body.resources.length).toBe(count);expect(body.bookings.length).toBe(total);
    await expect(page.locator('[data-render-mode="'+mode+'"]')).toBeVisible({timeout:15000});await expect(page.locator('[data-grid-focus=true]')).toHaveCount(1,{timeout:15000});await page.locator('.timeline-row .slot').first().waitFor({state:'attached',timeout:15000});
    const readyMs=Date.now()-t;const timing=await page.evaluate(async()=>{const grid=document.querySelector('.timeline')!,port=document.querySelector('.timeline-scroll')!;const frames:number[]=[];const start=performance.now();let previous=start;
     for(let i=0;i<12;i++){port.scrollTop=i*66;port.scrollLeft=700+i*24;await new Promise<void>(resolve=>requestAnimationFrame(now=>{frames.push(now-previous);previous=now;resolve();}));}
     return {rows:grid.querySelectorAll('.timeline-row').length,slots:grid.querySelectorAll('.slot').length,domNodes:grid.querySelectorAll('*').length,scrollFramesMs:frames};
    });
    const apiTiming=await page.evaluate(()=>performance.getEntriesByType('resource').filter(x=>x.name.includes('/schedule?')).at(-1)?.duration??null);const commits=await page.evaluate(()=>((window as any).__schedulingProfile??[]).map((x:any)=>({phase:x.phase,actualDuration:x.actualDuration,baseDuration:x.baseDuration})));
    console.log('PERF_TRIAL '+JSON.stringify({count,mode,trial,readyMs,apiTiming,rows:timing.rows,domNodes:timing.domNodes}));if(trial>0)samples.push({resources:count,bookings:total,mode,trial,readyMs,apiTiming,commits,...timing});
   }
  }
 }
 const result={environment:{node:process.version,browser:browser.version(),os:os.release(),cpu:os.cpus()[0]?.model,cpuCount:os.cpus().length,ram:os.totalmem(),viewport:page.viewportSize(),commit:process.env.GITHUB_SHA??'local',timestamp:new Date().toISOString()},method:'One discarded warm-up and five recorded full navigations per dataset/mode; same real API, database, layout; scroll-frame sample and explicit React production profiling build; cold/warm navigation comparison includes browser and API.',samples};
 await mkdir('test-results',{recursive:true});await writeFile('test-results/performance.json',JSON.stringify(result,null,2));
 const median=(a:number[])=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)];const p95=(a:number[])=>a.sort((a,b)=>a-b)[Math.ceil(a.length*.95)-1];
 for(const count of [100,200])for(const mode of ['virtual','full']){const s=samples.filter(x=>x.resources===count&&x.mode===mode);console.log('PERF_RESULT '+JSON.stringify({count,mode,medianReadyMs:median(s.map(x=>x.readyMs)),medianDomNodes:median(s.map(x=>x.domNodes)),medianRows:median(s.map(x=>x.rows)),medianApiMs:median(s.map(x=>x.apiTiming??0)),p95ApiMs:p95(s.map(x=>x.apiTiming??0)),p95ScrollFrameMs:p95(s.flatMap(x=>x.scrollFramesMs)),medianReactCommits:median(s.map(x=>x.commits.length)),medianReactRenderMs:median(s.map(x=>x.commits.reduce((n:number,c:any)=>n+c.actualDuration,0)))}));}
 expect(samples.filter(x=>x.mode==='virtual').every(x=>x.rows<40)).toBe(true);expect(samples.filter(x=>x.mode==='full').every(x=>x.rows===x.resources)).toBe(true);
});
