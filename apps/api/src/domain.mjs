import {randomUUID,createHash} from 'node:crypto';
import {createBooking,bookingFields,resolveBookingInterval,resolveLocal,LocalTimeError,uuid,version,resourceCreate,resourcePatch,calendarMappingInput,scheduleRange} from '../../../dist/index.js';
import {pool} from './auth/config.mjs';
export const utc=d=>new Date(d).toISOString().replace(/\.\d{3}Z$/,'Z');
export const bshape=b=>({id:b.id,resourceId:b.resource_id,title:b.title,startAt:utc(b.start_at),endAt:utc(b.end_at),entryZone:b.entry_zone,version:String(b.version),state:b.state,createdBy:b.created_by,updatedBy:b.updated_by,updatedAt:utc(b.updated_at)});
export const rshape=r=>({id:r.id,name:r.name,group:r.group_name,zone:r.zone,archived:!!r.archived_at,version:String(r.version),syncStatus:r.sync_state??'UNMAPPED'});
export function syncSummary(r,now=Date.now()){
 const state=r.sync_state??'UNMAPPED',age=r.last_success_at?now-new Date(r.last_success_at).getTime():Infinity;
 const writeAllowed=!r.archived_at&&(state==='UNMAPPED'||(['READY','RETRYING'].includes(state)&&age>=0&&age<=300000));
 return {resourceId:r.id,state,lastSuccessAt:r.last_success_at?utc(r.last_success_at):null,writeAllowed,reason:writeAllowed?null:r.archived_at?'Resource archived':r.blocking_reason??(age>300000?'Availability is stale':'External availability unavailable')};
}
export class Problem extends Error{constructor(status,code,message,details){super(message);Object.assign(this,{status,code,details});}}
export const fail=(status,code,message,details)=>{throw new Problem(status,code,message,details)};
export function problemBody(e,requestId){return {requestId,code:e.code,message:e.message,...(e.details?{details:e.details}:{})};}
export function parse(schema,value){const x=schema.safeParse(value);if(!x.success)fail(422,'VALIDATION_ERROR','Check the highlighted fields.',{fields:x.error.issues.map(i=>({path:i.path.join('.'),reason:i.message}))});return x.data;}
export function id(value){if(!uuid.safeParse(value).success)fail(404,'NOT_FOUND','Record not found.');return value;}
export function match(value){if(value===undefined)fail(428,'PRECONDITION_REQUIRED','Reload this record before editing.');const s=/^"([1-9]\d*)"$/.exec(String(value))?.[1];if(!version.safeParse(s).success)fail(422,'VALIDATION_ERROR','Invalid record version.');return s;}
const canon=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canon).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';
export const hashRequest=(method,path,body,etag)=>createHash('sha256').update(canon([method,path,body??null,etag??null])).digest('hex');
export async function scoped(w,actor,write,role,fn){
 id(w);const db=await pool.connect();
 try{
 await db.query(write?'BEGIN':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 const workspace=(await db.query('SELECT * FROM workspace WHERE id=$1'+(write?' FOR UPDATE':''),[w])).rows[0];
 const member=(await db.query('SELECT role FROM membership WHERE workspace_id=$1 AND user_id=$2',[w,actor])).rows[0];
 if(!workspace||!member)fail(404,'NOT_FOUND','Workspace not found.');
 if(role==='ADMIN'&&member.role!=='ADMIN'||role==='WRITE'&&member.role==='VIEWER')fail(403,'FORBIDDEN','You do not have permission to change this workspace.');
 const value=await fn(db,workspace,member.role);await db.query('COMMIT');return value;
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}
const resourceSQL="SELECT r.*,m.state AS sync_state,m.last_success_at,m.blocking_reason FROM resource r LEFT JOIN calendar_mapping m ON m.workspace_id=r.workspace_id AND m.resource_id=r.id WHERE r.workspace_id=$1";
export async function resources(db,w,ids=[]){return (await db.query(resourceSQL+(ids.length?' AND r.id=ANY($2::uuid[])':'')+' ORDER BY r.group_name,r.name,r.id LIMIT 201',ids.length?[w,ids]:[w])).rows;}
const resourceOne=async(db,w,r)=>{const x=(await resources(db,w,[id(r)]))[0];if(!x)fail(404,'NOT_FOUND','Resource not found.');return x;};
export async function getBooking(db,w,idValue){const b=(await db.query('SELECT * FROM booking WHERE workspace_id=$1 AND id=$2',[w,id(idValue)])).rows[0];if(!b)fail(404,'NOT_FOUND','Booking not found.');return b;}
export async function nextRevision(db,w){return String((await db.query('UPDATE workspace SET revision=revision+1 WHERE id=$1 RETURNING revision',[w])).rows[0].revision);}
export async function audit(db,w,actor,entity,op,kind,revision,before,after){await db.query("INSERT INTO audit(workspace_id,id,actor_type,actor_id,entity_id,operation_id,kind,revision,before_state,after_state) VALUES($1,$2,'USER',$3,$4,$5,$6,$7,$8,$9)",[w,randomUUID(),actor,entity,op,kind,revision,before??null,after??null]);}
export async function snapshot(db,w,workspace,q){
 const range=parse(scheduleRange,{from:q.from,to:q.to,resourceIds:q.resourceIds?String(q.resourceIds).split(','):[]});const rows=await resources(db,w,range.resourceIds);
 if(range.resourceIds.length&&rows.length!==range.resourceIds.length)fail(404,'NOT_FOUND','Resource not found.');
 if(rows.length>200)fail(422,'RANGE_TOO_LARGE','Select fewer resources.');
 const ids=rows.map(r=>r.id),p=[w,ids,range.from,range.to];
 const bookings=(await db.query("SELECT * FROM booking WHERE workspace_id=$1 AND resource_id=ANY($2::uuid[]) AND state='ACTIVE' AND end_at>$3 AND start_at<$4 LIMIT 10001",p)).rows;
 const blocks=(await db.query("SELECT e.id,m.resource_id,e.start_at,e.end_at FROM external_event e JOIN calendar_mapping m ON m.workspace_id=e.workspace_id AND m.id=e.mapping_id WHERE e.workspace_id=$1 AND m.resource_id=ANY($2::uuid[]) AND e.blocking AND e.kind<>'UNSUPPORTED' AND e.end_at>$3 AND e.start_at<$4 LIMIT 10001",p)).rows;
 if(bookings.length+blocks.length>10000)fail(422,'RANGE_TOO_LARGE','Narrow the date or resource range.');
 const collisions=(await db.query("SELECT c.booking_id,c.external_block_id,c.resource_id FROM external_collision c WHERE c.workspace_id=$1 AND c.resource_id=ANY($2::uuid[]) AND c.booking_id=ANY($3::uuid[]) AND c.external_block_id=ANY($4::uuid[])",[w,ids,bookings.map(b=>b.id),blocks.map(e=>e.id)])).rows;
 return {revision:String(workspace.revision),asOf:utc(Date.now()),resources:rows.map(rshape),bookings:bookings.map(bshape),externalBlocks:blocks.map(e=>({id:e.id,resourceId:e.resource_id,startAt:utc(e.start_at),endAt:utc(e.end_at),source:'GOOGLE_CALENDAR'})),collisions:collisions.map(c=>({bookingId:c.booking_id,externalBlockId:c.external_block_id,resourceId:c.resource_id})),syncStates:rows.map(r=>syncSummary(r))};
}
function resolve(fields){for(const path of ['start','end'])try{resolveLocal(fields[path],fields.zone);}catch(e){if(e instanceof LocalTimeError)fail(422,e.code,e.code==='LOCAL_TIME_GAP'?'This local time does not exist.':e.code==='LOCAL_TIME_AMBIGUOUS'?'Choose which occurrence of this time you mean.':'Choose a valid local time and offset.',{fields:[{path:path+'.offset',reason:e.code,validOffsets:e.validOffsets}]});throw e;}try{return resolveBookingInterval(fields);}catch(e){if(e instanceof LocalTimeError)fail(422,e.code,'Bookings must last 15 minutes to 7 days.');throw e;}}
async function checkAvailability(db,w,res,bookingId,range){
 const s=syncSummary(res);if(res.archived_at)fail(409,'RESOURCE_ARCHIVED','This resource is archived.');
 if(!s.writeAllowed)fail(409,'SYNC_UNAVAILABLE','External availability cannot be confirmed.',{resourceId:res.id,state:s.state,lastSuccessAt:s.lastSuccessAt});
 const p=[w,res.id,bookingId,range.startAt,range.endAt];
 const conflicts=(await db.query("SELECT id,start_at,end_at,version FROM booking WHERE workspace_id=$1 AND resource_id=$2 AND id<>$3 AND state='ACTIVE' AND end_at>$4 AND start_at<$5 ORDER BY start_at LIMIT 30",p)).rows;
 if(conflicts.length)fail(409,'BOOKING_OVERLAP','Resource is already booked.',{resourceId:res.id,attempted:range,conflicts:conflicts.map(b=>({bookingId:b.id,startAt:utc(b.start_at),endAt:utc(b.end_at),version:String(b.version)}))});
 const blocks=(await db.query("SELECT e.id,e.start_at,e.end_at FROM external_event e JOIN calendar_mapping m ON m.workspace_id=e.workspace_id AND m.id=e.mapping_id WHERE e.workspace_id=$1 AND m.resource_id=$2 AND e.blocking AND e.kind<>'UNSUPPORTED' AND e.end_at>$3 AND e.start_at<$4 ORDER BY e.start_at LIMIT 30",[w,res.id,range.startAt,range.endAt])).rows;
 if(blocks.length)fail(409,'EXTERNAL_BUSY','External calendar blocks this time.',{resourceId:res.id,attempted:range,blocks:blocks.map(b=>({id:b.id,startAt:utc(b.start_at),endAt:utc(b.end_at)}))});
}
export async function mutateBooking(db,w,actor,req,kind,bookingId){
 const key=parse(uuid,req.headers['idempotency-key']),etag=req.headers['if-match'],hash=hashRequest(req.method,req.url,req.body,etag);
 const prev=(await db.query('SELECT * FROM mutation_receipt WHERE workspace_id=$1 AND actor_id=$2 AND key=$3',[w,actor,key])).rows[0];
 if(prev){if(prev.request_hash!==hash)fail(409,'IDEMPOTENCY_MISMATCH','This operation key was already used.');return {status:prev.status,body:prev.body};}
 await db.query('SAVEPOINT operation');
 let status,body;
 try{
 const fields=kind==='create'?parse(createBooking,req.body):kind==='edit'?parse(bookingFields,req.body):null;
 const bid=kind==='create'?fields.id:id(bookingId);
 let old=kind==='create'?null:await getBooking(db,w,bid);
 if(old&&(String(old.version)!==match(etag)||old.state!=='ACTIVE'))fail(412,'VERSION_MISMATCH','This booking has changed.',{current:bshape(old)});
 if(kind==='create'&&(await db.query('SELECT 1 FROM booking WHERE workspace_id=$1 AND id=$2',[w,bid])).rowCount)fail(409,'IDEMPOTENCY_MISMATCH','Booking ID already exists.');
 let updated;
 if(kind==='cancel'){if(req.body&&Object.keys(req.body).length)fail(422,'VALIDATION_ERROR','Cancellation requires an empty body.');updated=(await db.query("UPDATE booking SET state='CANCELLED',version=version+1,updated_by=$3,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING *",[w,bid,actor])).rows[0];}
 else{
 const range=resolve(fields),res=await resourceOne(db,w,fields.resourceId);
 const changed=!old||old.resource_id!==fields.resourceId||utc(old.start_at)!==range.startAt||utc(old.end_at)!==range.endAt;
 const lockIds=[...new Set([fields.resourceId,...(old?[old.resource_id]:[])])].sort();await db.query('SELECT id FROM resource WHERE workspace_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE',[w,lockIds]);
 if(changed)await checkAvailability(db,w,res,bid,range);
 const p=[w,bid,fields.resourceId,fields.title,range.startAt,range.endAt,fields.zone,actor];
 updated=(await db.query(kind==='create'?"INSERT INTO booking(workspace_id,id,resource_id,title,start_at,end_at,entry_zone,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING *":"UPDATE booking SET resource_id=$3,title=$4,start_at=$5,end_at=$6,entry_zone=$7,updated_by=$8,updated_at=now(),version=version+1 WHERE workspace_id=$1 AND id=$2 RETURNING *",p)).rows[0];
 }
 const revision=await nextRevision(db,w);await audit(db,w,actor,bid,key,'booking.'+({create:'created',edit:'updated',cancel:'cancelled'}[kind]),revision,old?bshape(old):null,bshape(updated));
 status=kind==='create'?201:200;body={booking:bshape(updated),revision,operationId:key};
 }catch(e){
 await db.query('ROLLBACK TO SAVEPOINT operation');
 if(e.code==='23P01')e=new Problem(409,'BOOKING_OVERLAP','Resource was booked concurrently; refresh availability.');
 if(!(e instanceof Problem))throw e;status=e.status;body=problemBody(e,req.id);
 }
 await db.query('RELEASE SAVEPOINT operation');
 await db.query('INSERT INTO mutation_receipt(workspace_id,actor_id,key,request_hash,status,body) VALUES($1,$2,$3,$4,$5,$6)',[w,actor,key,hash,status,body]);return {status,body};
}
export async function mutateResource(db,w,actor,req,resourceId){
 const create=!resourceId,p=parse(create?resourceCreate:resourcePatch,req.body);let old=create?null:await resourceOne(db,w,resourceId);const rid=create?p.id:resourceId;
 if(old&&String(old.version)!==match(req.headers['if-match']))fail(412,'VERSION_MISMATCH','Resource has changed.',{current:rshape(old)});
 if(create&&(await db.query('SELECT 1 FROM resource WHERE workspace_id=$1 AND id=$2',[w,rid])).rowCount)fail(409,'IDEMPOTENCY_MISMATCH','Resource already exists.');
 if(old&&p.archived===true&&(await db.query("SELECT 1 FROM booking WHERE workspace_id=$1 AND resource_id=$2 AND state='ACTIVE' AND end_at>now() LIMIT 1",[w,rid])).rowCount)fail(409,'BOOKING_OVERLAP','Cancel or move active future bookings before archiving.');
 if(create)await db.query('INSERT INTO resource(workspace_id,id,name,group_name,zone) VALUES($1,$2,$3,$4,$5)',[w,rid,p.name,p.group,p.zone]);else await db.query('UPDATE resource SET name=$3,group_name=$4,zone=$5,archived_at=$6,version=version+1 WHERE workspace_id=$1 AND id=$2',[w,rid,p.name??old.name,p.group??old.group_name,p.zone??old.zone,p.archived===undefined?old.archived_at:p.archived?new Date():null]);
 const resource=rshape(await resourceOne(db,w,rid)),revision=await nextRevision(db,w);await audit(db,w,actor,rid,null,'resource.updated',revision,old?rshape(old):null,resource);return {resource,revision};
}
export async function mappings(db,w){
 const rows=(await db.query("SELECT m.*, (SELECT count(*)::int FROM external_event e WHERE e.workspace_id=m.workspace_id AND e.mapping_id=m.id) AS imported_count,(SELECT count(*)::int FROM external_collision c WHERE c.workspace_id=m.workspace_id AND c.resource_id=m.resource_id) AS conflict_count FROM calendar_mapping m WHERE m.workspace_id=$1 ORDER BY m.resource_id",[w])).rows;
 return rows.map(m=>({id:m.id,resourceId:m.resource_id,state:m.state,lastSuccessAt:m.last_success_at?utc(m.last_success_at):null,lastAttemptAt:m.last_attempt_at?utc(m.last_attempt_at):null,nextAttemptAt:m.next_attempt_at?utc(m.next_attempt_at):null,blockingReason:m.blocking_reason,importedCount:m.imported_count,conflictCount:m.conflict_count,configGeneration:String(m.config_generation)}));
}
export async function mapCalendar(db,w,actor,req,rid,remove){
 const r=await resourceOne(db,w,rid);if(String(r.version)!==match(req.headers['if-match']))fail(412,'VERSION_MISMATCH','Resource has changed.',{current:rshape(r)});
 if(!remove){
 const p=parse(calendarMappingInput,req.body);
 if(!(await db.query('SELECT 1 FROM calendar_connection WHERE workspace_id=$1 AND id=$2',[w,p.connectionRef])).rowCount)fail(404,'NOT_FOUND','Calendar connection not found.');
 if((await db.query('SELECT 1 FROM calendar_mapping WHERE workspace_id=$1 AND calendar_id=$2 AND resource_id<>$3',[w,p.calendarId,rid])).rowCount)fail(409,'IDEMPOTENCY_MISMATCH','Calendar already mapped.');
 await db.query('DELETE FROM calendar_mapping WHERE workspace_id=$1 AND resource_id=$2',[w,rid]);await db.query('INSERT INTO calendar_mapping(workspace_id,id,resource_id,connection_id,calendar_id,calendar_zone) VALUES($1,$2,$3,$4,$5,$6)',[w,randomUUID(),rid,p.connectionRef,p.calendarId,p.calendarZone]);
 }else await db.query('DELETE FROM calendar_mapping WHERE workspace_id=$1 AND resource_id=$2',[w,rid]);
 await db.query('UPDATE resource SET version=version+1 WHERE workspace_id=$1 AND id=$2',[w,rid]);const resource=rshape(await resourceOne(db,w,rid)),revision=await nextRevision(db,w);await audit(db,w,actor,rid,null,'calendar.mapping_changed',revision,rshape(r),resource);return {resource,revision};
}
