import { classifyProviderResponse, providerError, listRequest, parseTimed, normalizeGoogleEvent, googleFetchTransport, readGooglePages, externalWriteAllowed } from './google.mjs';
function equal(actual,expected,message){if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error(message+' '+JSON.stringify(actual)+' != '+JSON.stringify(expected));}
async function runProviderChecks(){
 const passed=[],check=async(name,fn)=>{await fn();passed.push(name);};
 const dateBoundary=(date,zone)=>{if(zone!=='Asia/Singapore'||!/^\d{4}-\d\d-\d\d$/.test(date))throw Error('fixture zone');return new Date(Date.parse(date+'T00:00:00+08:00')).toISOString();};
 const busy={id:'busy',status:'confirmed',summary:'DO NOT RETAIN',start:{dateTime:'2026-12-21T09:00:00+08:00'},end:{dateTime:'2026-12-21T10:00:00+08:00'}};
 const request=(responses,syncToken=null)=>{const requests=[],stages=[];let refresh=0;return {requests,stages,get refresh(){return refresh;},run:()=>readGooglePages({calendarId:'resource/a@example.invalid',calendarZone:'Asia/Singapore',syncToken,getAccessToken:async()=> 'synthetic-old-token',refreshAccessToken:async()=>{refresh++;return 'synthetic-new-token';},dateBoundary,stage:async(events,page)=>stages.push({events,page}),transport:async(req)=>{requests.push(req);const response=responses.shift();if(response instanceof Error)throw response;return response;}})};};
 const ok=body=>({status:200,body,retryAfter:null});
 const failure=async(fn,kind)=>{let caught;try{await fn();}catch(e){caught=e.kind;}equal(caught,kind,'error kind');};
 await check('fixed request parameters and encoded calendar identity',async()=>{const url=listRequest('a/b@example.invalid','t+/', 'p=1');equal(url,'https://www.googleapis.com/calendar/v3/calendars/a%2Fb%40example.invalid/events?maxResults=250&showDeleted=true&singleEvents=false&timeZone=UTC&syncToken=t%2B%2F&pageToken=p%3D1','url');});
 await check('full sync stages every page and returns only terminal token',async()=>{const r=request([ok({items:[busy],nextPageToken:'p'}),ok({items:[],nextSyncToken:'t'})]);equal(await r.run(),{nextSyncToken:'t',pageCount:2,eventCount:1,mode:'FULL'},'full result');equal(r.stages.length,2,'stages');equal(r.requests[0].url.includes('syncToken'),false,'no initial token');equal(r.requests[1].url.includes('pageToken=p'),true,'second page');});
 await check('incremental pages retain original sync token and apply id-only cancellation',async()=>{const r=request([ok({items:[{id:'busy',status:'cancelled'}],nextPageToken:'p'}),ok({items:[],nextSyncToken:'next'})],'old');equal((await r.run()).nextSyncToken,'next','token');equal(r.requests.every(q=>q.url.includes('syncToken=old')),true,'original token each page');equal(r.stages[0].events,[{providerId:'busy',action:'DELETE'}],'tombstone');});
 await check('same duplicate normalized identity is staged once',async()=>{const r=request([ok({items:[busy],nextPageToken:'p'}),ok({items:[busy],nextSyncToken:'t'})]);equal((await r.run()).eventCount,1,'unique');equal(r.stages[1].events,[],'dedupe');});
 await check('inconsistent duplicate and repeated token fail before publication',async()=>{await failure(request([ok({items:[busy],nextPageToken:'p'}),ok({items:[{...busy,status:'cancelled'}],nextSyncToken:'t'})]).run,'INCONSISTENT_DUPLICATE');await failure(request([ok({items:[],nextPageToken:'p'}),ok({items:[],nextPageToken:'p'})]).run,'MALFORMED_PAGE');});
 await check('malformed or ambiguous page never produces terminal token',async()=>{await failure(request([ok({items:[]})]).run,'MALFORMED_PAGE');await failure(request([ok({items:[],nextPageToken:'p',nextSyncToken:'t'})]).run,'MALFORMED_PAGE');await failure(request([ok({items:[{}],nextSyncToken:'t'})]).run,'MALFORMED_PAGE');});
 await check('410 invalidation, retryable error and interrupted page',async()=>{await failure(request([{status:410,body:{}}],'expired').run,'TOKEN_INVALID');await failure(request([{status:429,body:{},retryAfter:'30'}]).run,'RETRYABLE');await failure(request([ok({items:[busy],nextPageToken:'p'}),new Error('timeout')]).run,'RETRYABLE');});
 await check('401 refresh only once; 403 access loss vs rate limit',async()=>{const r=request([{status:401,body:{}},ok({items:[],nextSyncToken:'t'})]);await r.run();equal(r.refresh,1,'refresh');equal(r.requests.map(q=>q.token),['synthetic-old-token','synthetic-new-token'],'tokens');await failure(request([{status:401,body:{}},{status:401,body:{}}]).run,'AUTH_REQUIRED');equal(classifyProviderResponse(403,{error:{errors:[{reason:'rateLimitExceeded'}]}}).kind,'RETRYABLE','quota');equal(classifyProviderResponse(403,{}).kind,'AUTH_REQUIRED','denial');});
 await check('timed canonicalization and metadata privacy',async()=>{const e=normalizeGoogleEvent(busy,'Asia/Singapore',dateBoundary);equal(e.startAt,'2026-12-21T01:00:00.000Z','UTC');equal(e.blocking,true,'busy');equal('summary' in e,false,'no title');equal(normalizeGoogleEvent({...busy,transparency:'transparent'},'Asia/Singapore',dateBoundary).blocking,false,'transparent');});
 await check('all-day exclusive end and unsupported recurrence fail closed',async()=>{const a=normalizeGoogleEvent({id:'day',start:{date:'2026-12-21'},end:{date:'2026-12-22'}},'Asia/Singapore',dateBoundary);equal([a.kind,a.startAt,a.endAt],['ALL_DAY','2026-12-20T16:00:00.000Z','2026-12-21T16:00:00.000Z'],'all day');equal(normalizeGoogleEvent({...busy,recurrence:['RRULE:FREQ=WEEKLY']},'Asia/Singapore',dateBoundary).kind,'UNSUPPORTED','recurrence');equal(normalizeGoogleEvent({...busy,start:{dateTime:'2026-02-30T09:00:00Z'}},'Asia/Singapore',dateBoundary).kind,'UNSUPPORTED','invalid date');});
 await check('stale unsupported and unknown external data cannot authorize writes',async()=>{const now=Date.parse('2026-12-21T01:05:00Z');equal(externalWriteAllowed('READY','2026-12-21T01:00:00Z',now),true,'boundary');equal(externalWriteAllowed('READY','2026-12-21T00:59:59Z',now),false,'stale');for(const state of ['AUTH_REQUIRED','UNSUPPORTED','RESYNC_REQUIRED','FAILED','unknown'])equal(externalWriteAllowed(state,'2026-12-21T01:04:00Z',now),false,state);equal(externalWriteAllowed('UNMAPPED',null,now),true,'unmapped');});
 return passed;
}
const passed=await runProviderChecks();
for(const name of passed) console.log('PASS '+name);
console.log(passed.length+' provider boundary checks passed');

import {roundExternalBoundary} from './google.mjs';
function testRounding(){
  const cases=[
   ['2026-12-21T01:00:00.999999Z','start','2026-12-21T01:00:00Z'],
   ['2026-12-21T01:00:00.000001Z','end','2026-12-21T01:00:01Z'],
   ['2026-12-21T09:00:00+08:00','end','2026-12-21T01:00:00Z'],
   ['2026-12-21T09:00:00.000+08:00','end','2026-12-21T01:00:00Z']
  ];
  for(const [v,e,w] of cases)if(roundExternalBoundary(v,e)!==w)throw Error('External boundary rounding failed');
  return cases.length;
}
console.log('PASS '+testRounding()+' conservative external occupancy precision cases');
