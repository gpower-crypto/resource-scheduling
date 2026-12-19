// Candidate read-only Google Calendar boundary. No publish, token persistence or DB state here.
// Worker owns leases, staging, atomic publication and 410 invalidation.
export function classifyProviderResponse(status,body,retryAfter){
 const reasons=Array.isArray(body?.error?.errors)?body.error.errors.map(x=>x?.reason):[];
 if(status===410)return {kind:'TOKEN_INVALID',retryAfter:null};
 if(status===401||status===404||status===403&&!reasons.some(x=>['rateLimitExceeded','userRateLimitExceeded','quotaExceeded'].includes(x)))return {kind:'AUTH_REQUIRED',retryAfter:null};
 if(status===429||status===403||status>=500)return {kind:'RETRYABLE',retryAfter:retryAfter??null};
 return {kind:'FAILED',retryAfter:null};
}

export function providerError(kind,retryAfter=null){const error=new Error(kind);error.kind=kind;error.retryAfter=retryAfter;return error;}

export function listRequest(calendarId,syncToken,pageToken){
 if(typeof calendarId!=='string'||calendarId.length<1||calendarId.length>1024)throw providerError('FAILED');
 const query=[['maxResults','250'],['showDeleted','true'],['singleEvents','false'],['timeZone','UTC']];
 if(syncToken)query.push(['syncToken',syncToken]);
 if(pageToken)query.push(['pageToken',pageToken]);
 return 'https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(calendarId)+'/events?'+query.map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');
}

export function parseTimed(value){
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value))return null;
 const [year,month,day,hour,minute,second]=[value.slice(0,4),value.slice(5,7),value.slice(8,10),value.slice(11,13),value.slice(14,16),value.slice(17,19)].map(Number);
 if(month<1||month>12||day<1||hour>23||minute>59||second>59)return null;
 const d=new Date(Date.UTC(year,month-1,day));
 if(d.getUTCFullYear()!==year||d.getUTCMonth()!==month-1||d.getUTCDate()!==day)return null;
 const instant=Date.parse(value);
 return Number.isFinite(instant)?new Date(instant).toISOString():null;
}

export function normalizeGoogleEvent(item,calendarZone,dateBoundary){
 if(!item||typeof item.id!=='string'||item.id.length<1||item.id.length>1024)throw providerError('MALFORMED_PAGE');
 const providerId=item.id;
 // Cancelled entries can legally consist solely of ID and status.
 if(item.status==='cancelled')return {providerId,action:'DELETE'};
 const etag=typeof item.etag==='string'?item.etag:null;
 const unsupported=reason=>({providerId,action:'UPSERT',etag,kind:'UNSUPPORTED',blocking:true,startAt:null,endAt:null,unsupportedReason:reason});
 if(item.recurringEventId||Array.isArray(item.recurrence)&&item.recurrence.length||item.originalStartTime)return unsupported('RECURRING_EVENT');
 if(item.status!==undefined&&!['confirmed','tentative'].includes(item.status))return unsupported('UNKNOWN_STATUS');
 let startAt,endAt,kind;
 if(item.start?.date&&item.end?.date&&!item.start?.dateTime&&!item.end?.dateTime){
  kind='ALL_DAY';
  if(!/^\d{4}-\d\d-\d\d$/.test(item.start.date)||!/^\d{4}-\d\d-\d\d$/.test(item.end.date))return unsupported('INVALID_ALL_DAY');
  try{startAt=dateBoundary(item.start.date,calendarZone);endAt=dateBoundary(item.end.date,calendarZone);}catch{return unsupported('INVALID_ALL_DAY');}
  startAt=parseTimed(startAt);endAt=parseTimed(endAt);if(startAt&&endAt){startAt=roundExternalBoundary(startAt,'start');endAt=roundExternalBoundary(endAt,'end');}
 }else if(item.start?.dateTime&&item.end?.dateTime&&!item.start?.date&&!item.end?.date){
  kind='TIMED';startAt=parseTimed(item.start.dateTime);endAt=parseTimed(item.end.dateTime);if(startAt&&endAt){startAt=roundExternalBoundary(item.start.dateTime,'start');endAt=roundExternalBoundary(item.end.dateTime,'end');}
 }else return unsupported('INVALID_INTERVAL');
 if(!startAt||!endAt||Date.parse(endAt)<=Date.parse(startAt))return unsupported('INVALID_INTERVAL');
 if(item.transparency!==undefined&&!['opaque','transparent'].includes(item.transparency))return unsupported('UNKNOWN_TRANSPARENCY');
 return {providerId,action:'UPSERT',etag,kind,blocking:item.transparency!=='transparent',startAt,endAt,unsupportedReason:null};
}

export async function googleFetchTransport({url,token,timeoutMs}){
 // The production transport only accepts the fixed Google API origin.
 if(!url.startsWith('https://www.googleapis.com/calendar/v3/calendars/'))throw providerError('FAILED');
 const response=await fetch(url,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(timeoutMs)});
 let body;
 try{body=await response.json();}catch{if(response.ok)throw providerError('MALFORMED_PAGE');body=null;}
 return {status:response.status,body,retryAfter:response.headers.get('Retry-After')};
}

export async function readGooglePages({calendarId,calendarZone,syncToken=null,getAccessToken,refreshAccessToken,stage,dateBoundary,transport=googleFetchTransport,timeoutMs=10000,maxPages=100}){
 if(!Number.isInteger(maxPages)||maxPages<1||maxPages>100)throw providerError('FAILED');
 let access=await getAccessToken(),pageToken=null,refreshed=false,count=0;
 const seenPageTokens=new Set(),seenEvents=new Map();
 for(let page=1;page<=maxPages;page++){
  const url=listRequest(calendarId,syncToken,pageToken);
  let response;
  const request=async()=>{try{return await transport({url,token:access,timeoutMs});}catch(error){if(error?.kind)throw error;throw providerError('RETRYABLE');}};
  response=await request();
  if(response.status===401&&!refreshed){refreshed=true;access=await refreshAccessToken();response=await request();}
  if(response.status!==200){const c=classifyProviderResponse(response.status,response.body,response.retryAfter);throw providerError(c.kind,c.retryAfter);}
  const body=response.body,items=body?.items;
  const continuation=body?.nextPageToken,terminal=body?.nextSyncToken;
  if(!Array.isArray(items)||items.length>250||Boolean(continuation)===Boolean(terminal)||continuation&&typeof continuation!=='string'||terminal&&typeof terminal!=='string')throw providerError('MALFORMED_PAGE');
  const normalized=[];
  for(const raw of items){
   const event=normalizeGoogleEvent(raw,calendarZone,dateBoundary);
   const fingerprint=JSON.stringify(event);
   if(seenEvents.has(event.providerId)){if(seenEvents.get(event.providerId)!==fingerprint)throw providerError('INCONSISTENT_DUPLICATE');continue;}
   seenEvents.set(event.providerId,fingerprint);normalized.push(event);count++;
  }
  // stage must be durable and scoped by run ID, never publish to active mirror.
  await stage(normalized,page);
  if(terminal)return {nextSyncToken:terminal,pageCount:page,eventCount:count,mode:syncToken?'INCREMENTAL':'FULL'};
  if(seenPageTokens.has(continuation))throw providerError('MALFORMED_PAGE');
  seenPageTokens.add(continuation);pageToken=continuation;
 }
 throw providerError('UNSUPPORTED_VOLUME');
}

export function externalWriteAllowed(state,lastSuccessAt,nowMs){
 if(state==='UNMAPPED')return true;
 if(!['READY','RETRYING'].includes(state)||typeof lastSuccessAt!=='string')return false;
 const age=nowMs-Date.parse(lastSuccessAt);
 return Number.isFinite(age)&&age>=0&&age<=300000;
}

// For the API's whole-second interval representation, round external occupancy outward.
// Call only after strict provider validation, using original RFC3339 value.
export function roundExternalBoundary(value,edge){
  const ms=Date.parse(value);
  if(!Number.isFinite(ms)||!['start','end'].includes(edge))return null;
  const floor=Math.floor(ms/1000)*1000;
  const fractional=/\.(\d+)(?:Z|[+-]\d\d:\d\d)$/.exec(value)?.[1];
  const hasFraction=Boolean(fractional&&/[1-9]/.test(fractional));
  const rounded=edge==='end'&&hasFraction?floor+1000:floor;
  return new Date(rounded).toISOString().replace('.000Z','Z');
}
