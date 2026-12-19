import pg from 'pg';
import {randomUUID,createDecipheriv} from 'node:crypto';
import {Temporal} from '@js-temporal/polyfill';
import {readGooglePages} from './provider/google.mjs';
const err=kind=>Object.assign(new Error(kind),{kind});
const dateBoundary=(date,zone)=>{const d=Temporal.PlainDate.from(date),z=d.toZonedDateTime(zone);if(!z.toPlainDate().equals(d))throw err('MALFORMED_PAGE');return z.toInstant().toString();};
async function tx(pool,fn){const db=await pool.connect();try{await db.query('BEGIN');const v=await fn(db);await db.query('COMMIT');return v;}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
async function claim(pool){return tx(pool,async db=>{
 const m=(await db.query("SELECT * FROM calendar_mapping WHERE next_attempt_at<=now() AND (lease_until IS NULL OR lease_until<=now()) AND state<>'AUTH_REQUIRED' ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED")).rows[0];if(!m)return null;
 await db.query("UPDATE sync_attempt SET status='ABANDONED',finished_at=now(),error_class='LEASE_EXPIRED' WHERE workspace_id=$1 AND mapping_id=$2 AND status='RUNNING'",[m.workspace_id,m.id]);
 await db.query("DELETE FROM sync_stage s USING sync_attempt a WHERE s.workspace_id=a.workspace_id AND s.mapping_id=a.mapping_id AND s.run_id=a.run_id AND a.workspace_id=$1 AND a.mapping_id=$2 AND a.status='ABANDONED'",[m.workspace_id,m.id]);
 const row=(await db.query("UPDATE calendar_mapping SET fence=fence+1,lease_until=now()+interval '90 seconds',last_attempt_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING *",[m.workspace_id,m.id])).rows[0];
 const runId=randomUUID(),mode=row.sync_token?'INCREMENTAL':'FULL';await db.query("INSERT INTO sync_attempt(workspace_id,mapping_id,run_id,fence,config_generation,mode,status) VALUES($1,$2,$3,$4,$5,$6,'RUNNING')",[row.workspace_id,row.id,runId,row.fence,row.config_generation,mode]);return {...row,runId,mode};
 });}
async function guarded(db,m,lockWorkspace){
 if(lockWorkspace){if(!(await db.query('SELECT id FROM workspace WHERE id=$1 FOR UPDATE',[m.workspace_id])).rowCount)return false;await db.query('SELECT id FROM resource WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[m.workspace_id,m.resource_id]);}
 const current=(await db.query("SELECT * FROM calendar_mapping WHERE workspace_id=$1 AND id=$2 AND fence=$3 AND config_generation=$4 AND lease_until>now() FOR UPDATE",[m.workspace_id,m.id,m.fence,m.config_generation])).rows[0];return current&&current.sync_token===m.sync_token;
}
async function stage(pool,m,events,page){await tx(pool,async db=>{
 if(!await guarded(db,m,false))throw err('LEASE_LOST');
 for(const event of events)await db.query("INSERT INTO sync_stage(workspace_id,mapping_id,run_id,provider_event_id,payload) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",[m.workspace_id,m.id,m.runId,event.providerId,event]);
 await db.query('UPDATE sync_attempt SET page_count=$4 WHERE workspace_id=$1 AND mapping_id=$2 AND run_id=$3',[m.workspace_id,m.id,m.runId,page]);await db.query("UPDATE calendar_mapping SET lease_until=now()+interval '90 seconds' WHERE workspace_id=$1 AND id=$2",[m.workspace_id,m.id]);
 });}
async function publish(pool,m,result){return tx(pool,async db=>{
 if(!await guarded(db,m,true))return false;
 if(m.mode==='FULL')await db.query('DELETE FROM external_event WHERE workspace_id=$1 AND mapping_id=$2',[m.workspace_id,m.id]);
 const changes=(await db.query('SELECT payload FROM sync_stage WHERE workspace_id=$1 AND mapping_id=$2 AND run_id=$3',[m.workspace_id,m.id,m.runId])).rows;
 for(const {payload:e} of changes){
 if(e.action==='DELETE'){await db.query('DELETE FROM external_event WHERE workspace_id=$1 AND mapping_id=$2 AND provider_event_id=$3',[m.workspace_id,m.id,e.providerId]);continue;}
 await db.query("INSERT INTO external_event(workspace_id,mapping_id,provider_event_id,id,etag,kind,start_at,end_at,blocking,unsupported_reason,snapshot_generation) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(workspace_id,mapping_id,provider_event_id) DO UPDATE SET etag=excluded.etag,kind=excluded.kind,start_at=excluded.start_at,end_at=excluded.end_at,blocking=excluded.blocking,unsupported_reason=excluded.unsupported_reason,snapshot_generation=excluded.snapshot_generation",[m.workspace_id,m.id,e.providerId,randomUUID(),e.etag,e.kind,e.startAt,e.endAt,e.blocking,e.unsupportedReason,m.fence]);
 }
 const unsupported=(await db.query("SELECT unsupported_reason FROM external_event WHERE workspace_id=$1 AND mapping_id=$2 AND kind='UNSUPPORTED' LIMIT 1",[m.workspace_id,m.id])).rows[0];
 await db.query("UPDATE calendar_mapping SET state=$3,sync_token=$4,last_success_at=now(),next_attempt_at=now()+interval '60 seconds',lease_until=NULL,failure_count=0,blocking_reason=$5 WHERE workspace_id=$1 AND id=$2",[m.workspace_id,m.id,unsupported?'UNSUPPORTED':'READY',result.nextSyncToken,unsupported?.unsupported_reason??null]);
 await db.query("UPDATE sync_attempt SET status='PUBLISHED',finished_at=now() WHERE workspace_id=$1 AND mapping_id=$2 AND run_id=$3",[m.workspace_id,m.id,m.runId]);await db.query('DELETE FROM sync_stage WHERE workspace_id=$1 AND mapping_id=$2 AND run_id=$3',[m.workspace_id,m.id,m.runId]);await db.query('UPDATE workspace SET revision=revision+1 WHERE id=$1',[m.workspace_id]);return true;
 });}
function retrySeconds(m,e){const parsed=Number(e.retryAfter);const header=e.retryAfter&&!Number.isFinite(parsed)?Math.max(0,(Date.parse(e.retryAfter)-Date.now())/1000):parsed;return Math.max(5,Math.min(300,Math.max(Number.isFinite(header)?header:0,5*2**Math.min(6,m.failure_count)+(Math.random()*5))));}
async function failAttempt(pool,m,e){return tx(pool,async db=>{
 if(!await guarded(db,m,true))return false;
 const purge=['TOKEN_INVALID','AUTH_REQUIRED'].includes(e.kind);const state=e.kind==='TOKEN_INVALID'?'RESYNC_REQUIRED':e.kind==='AUTH_REQUIRED'?'AUTH_REQUIRED':e.kind==='RETRYABLE'?(m.state==='UNSUPPORTED'?'UNSUPPORTED':m.state==='FAILED'?'FAILED':'RETRYING'):'FAILED';
 if(purge)await db.query('DELETE FROM external_event WHERE workspace_id=$1 AND mapping_id=$2',[m.workspace_id,m.id]);
 await db.query("UPDATE calendar_mapping SET state=$3,sync_token=CASE WHEN $4 THEN NULL ELSE sync_token END,last_success_at=CASE WHEN $4 THEN NULL ELSE last_success_at END,lease_until=NULL,failure_count=failure_count+1,next_attempt_at=now()+($5::double precision*interval '1 second'),blocking_reason=$6 WHERE workspace_id=$1 AND id=$2",[m.workspace_id,m.id,state,purge,e.kind==='TOKEN_INVALID'?1:retrySeconds(m,e),e.kind??'FAILED']);
 await db.query("UPDATE sync_attempt SET status='FAILED',finished_at=now(),error_class=$4 WHERE workspace_id=$1 AND mapping_id=$2 AND run_id=$3",[m.workspace_id,m.id,m.runId,e.kind??'FAILED']);await db.query('DELETE FROM sync_stage WHERE workspace_id=$1 AND mapping_id=$2 AND run_id=$3',[m.workspace_id,m.id,m.runId]);await db.query('UPDATE workspace SET revision=revision+1 WHERE id=$1',[m.workspace_id]);return true;
 });}
function credentials(pool,m){
 let token=null;async function refresh(){
 const {CALENDAR_CLIENT_ID:clientId,CALENDAR_CLIENT_SECRET:clientSecret,CALENDAR_TOKEN_ENCRYPTION_KEY:key}=process.env;if(!clientId||!clientSecret||!key)throw err('AUTH_REQUIRED');
 const row=(await pool.query('SELECT encrypted_refresh_token FROM calendar_connection WHERE workspace_id=$1 AND id=$2',[m.workspace_id,m.connection_id])).rows[0];if(!row)throw err('AUTH_REQUIRED');
 let refreshToken;try{const bytes=row.encrypted_refresh_token,k=Buffer.from(key,'base64');if(k.length!==32||bytes.length<29)throw Error('bad envelope');const d=createDecipheriv('aes-256-gcm',k,bytes.subarray(0,12));d.setAAD(Buffer.from(m.workspace_id+':'+m.connection_id));d.setAuthTag(bytes.subarray(12,28));refreshToken=Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString('utf8');}catch{throw err('AUTH_REQUIRED');}
 let response;try{response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:refreshToken,grant_type:'refresh_token'}),redirect:'error',signal:AbortSignal.timeout(10000)});}catch{throw err('RETRYABLE');}
 if(!response.ok)throw err(response.status===429||response.status>=500?'RETRYABLE':'AUTH_REQUIRED');const data=await response.json();if(typeof data.access_token!=='string')throw err('AUTH_REQUIRED');token=data.access_token;return token;
 }return {getAccessToken:()=>token??refresh(),refreshAccessToken:refresh};
}
export async function runOnce(pool,{transport,credentialProvider=credentials}={}){
 const m=await claim(pool);if(!m)return {state:'IDLE'};try{const c=credentialProvider(pool,m);const result=await readGooglePages({calendarId:m.calendar_id,calendarZone:m.calendar_zone,syncToken:m.sync_token,...c,dateBoundary,transport,stage:(events,page)=>stage(pool,m,events,page)});const committed=await publish(pool,m,result);return {state:committed?'PUBLISHED':'LEASE_LOST',pageCount:result.pageCount};}catch(e){if(e.kind==='LEASE_LOST')return {state:'LEASE_LOST'};const committed=await failAttempt(pool,m,e);return {state:committed?'FAILED':'LEASE_LOST',reason:e.kind??'FAILED'};}
}
if(process.argv[1]&&new URL('file://'+process.argv[1]).href===import.meta.url){
 if(!process.env.DATABASE_URL)throw Error('DATABASE_URL required');const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});let stop=false;for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>{stop=true;});
 while(!stop){try{const r=await runOnce(pool);console.log(JSON.stringify({event:'calendar_worker',...r}));if(r.state==='IDLE')await new Promise(r=>setTimeout(r,5000));}catch(e){console.error(JSON.stringify({event:'worker_error',code:e.code??'UNKNOWN'}));await new Promise(r=>setTimeout(r,5000));}}await pool.end();
}
