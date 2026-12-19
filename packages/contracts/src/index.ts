import { z } from 'zod';
import { Temporal } from '@js-temporal/polyfill';

export const uuid = z.string().uuid();
export const subjectId = z.string().min(1).max(128);
export const revision = z.string().regex(/^(0|[1-9]\d*)$/).refine(v=>/^(0|[1-9]\d*)$/.test(v)&&v.length<=19&&BigInt(v)<=9223372036854775807n);
export const version = revision.refine(v=>v!=='0');
export const utcInstant = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/).refine(v=>{
  try { Temporal.Instant.from(v); return true; } catch { return false; }
});
export const zone = z.string().min(1).max(128).refine(v=>{
  if (/^[+-]/.test(v)) return false;
  try { new Intl.DateTimeFormat('en',{timeZone:v}); return true; } catch {return false;}
});
export const localTime = z.object({
  local:z.string().regex(/^(20\d\d|2100)-\d\d-\d\dT\d\d:\d\d$/),
  offset:z.string().regex(/^[+-](?:[01]\d|2[0-3]):[0-5]\d$/).optional(),
}).strict();
export const bookingFields = z.object({resourceId:uuid,title:z.string().trim().min(1).max(120),start:localTime,end:localTime,zone}).strict();
export const createBooking = bookingFields.extend({id:uuid}).strict();
function validOrderedInstants(start:string,end:string):boolean {
 try { return Temporal.Instant.compare(start,end)<0; } catch { return false; }
}
export const booking = z.object({
 id:uuid,resourceId:uuid,title:z.string().min(1).max(120),startAt:utcInstant,endAt:utcInstant,entryZone:zone,
 version,state:z.enum(['ACTIVE','CANCELLED']),createdBy:subjectId,updatedBy:subjectId,updatedAt:utcInstant
}).strict().refine(b=>validOrderedInstants(b.startAt,b.endAt),{message:'End must follow start'});
export const mutationResponse = z.object({booking,revision,operationId:uuid}).strict();
export const role=z.enum(['ADMIN','SCHEDULER','VIEWER']);
export const syncState=z.enum(['UNMAPPED','RESYNC_REQUIRED','READY','RETRYING','AUTH_REQUIRED','UNSUPPORTED','FAILED']);
export const resource=z.object({id:uuid,name:z.string().min(1).max(120),group:z.string().min(1).max(120),zone,archived:z.boolean(),version,syncStatus:syncState}).strict();
export const resourceCreate=z.object({id:uuid,name:z.string().trim().min(1).max(120),group:z.string().trim().min(1).max(120),zone}).strict();
export const resourcePatch=resourceCreate.omit({id:true}).partial().extend({archived:z.boolean().optional()}).strict().refine(v=>Object.keys(v).length>0);
export const externalBlock=z.object({id:uuid,resourceId:uuid,startAt:utcInstant,endAt:utcInstant,source:z.literal('GOOGLE_CALENDAR')}).strict().refine(b=>validOrderedInstants(b.startAt,b.endAt));
export const collision=z.object({bookingId:uuid,externalBlockId:uuid,resourceId:uuid}).strict();
export const syncSummary=z.object({resourceId:uuid,state:syncState,lastSuccessAt:utcInstant.nullable(),writeAllowed:z.boolean(),reason:z.string().nullable()}).strict();
export const scheduleSnapshot=z.object({revision,asOf:utcInstant,resources:z.array(resource).max(200),bookings:z.array(booking),externalBlocks:z.array(externalBlock),collisions:z.array(collision),syncStates:z.array(syncSummary)}).strict().refine(v=>v.bookings.length+v.externalBlocks.length<=10000);
export const scheduleRange=z.object({from:utcInstant,to:utcInstant,resourceIds:z.array(uuid).max(200)}).strict().refine(v=>{
 try {
  const span=Temporal.Instant.from(v.to).epochMilliseconds-Temporal.Instant.from(v.from).epochMilliseconds;
  return span>0 && span<=80*3600000 && new Set(v.resourceIds).size===v.resourceIds.length;
 } catch { return false; }
});
export const problemCode=z.enum(['UNAUTHENTICATED','FORBIDDEN','NOT_FOUND','VALIDATION_ERROR','LOCAL_TIME_GAP','LOCAL_TIME_AMBIGUOUS','OFFSET_MISMATCH','BOOKING_OVERLAP','EXTERNAL_BUSY','SYNC_UNAVAILABLE','RESOURCE_ARCHIVED','IDEMPOTENCY_MISMATCH','VERSION_MISMATCH','PRECONDITION_REQUIRED','RANGE_TOO_LARGE','RATE_LIMITED','UNAVAILABLE']);
export const problem=z.object({requestId:z.string().min(1),code:problemCode,message:z.string().min(1),details:z.record(z.string(),z.unknown()).optional()}).strict();
export const operationReceipt=z.object({state:z.enum(['COMMITTED','REJECTED']),status:z.number().int().min(200).max(499),body:z.union([mutationResponse,problem])}).strict().refine(x=>x.state==='COMMITTED'?x.status>=200&&x.status<300&&mutationResponse.safeParse(x.body).success:x.status>=400&&problem.safeParse(x.body).success);
export const calendarMappingInput=z.object({connectionRef:uuid,calendarId:z.string().min(1).max(1024),calendarZone:zone}).strict();
export const googleListPage=z.object({items:z.array(z.object({id:z.string().min(1).max(1024),status:z.string().optional(),etag:z.string().optional()}).passthrough()).max(250),nextPageToken:z.string().min(1).optional(),nextSyncToken:z.string().min(1).optional()}).passthrough().refine(v=>Boolean(v.nextPageToken)!==Boolean(v.nextSyncToken),'Exactly one continuation or terminal token is required');
export type Booking=z.infer<typeof booking>;
export type BookingFields=z.infer<typeof bookingFields>;
export type ScheduleSnapshot=z.infer<typeof scheduleSnapshot>;
export type Resource=z.infer<typeof resource>;
export type MutationResponse=z.infer<typeof mutationResponse>;
export type Problem=z.infer<typeof problem>;

export class LocalTimeError extends Error {
  constructor(public readonly code:'LOCAL_TIME_GAP'|'LOCAL_TIME_AMBIGUOUS'|'OFFSET_MISMATCH'|'VALIDATION_ERROR',public readonly validOffsets:string[]=[]){super(code);this.name='LocalTimeError';}
}
export function resolveLocal(input:z.infer<typeof localTime>, timeZone:string):Temporal.Instant {
  if(!localTime.safeParse(input).success||!zone.safeParse(timeZone).success) throw new LocalTimeError('VALIDATION_ERROR');
  let wall:Temporal.PlainDateTime;
  try {wall=Temporal.PlainDateTime.from(input.local);} catch {throw new LocalTimeError('VALIDATION_ERROR');}
  const earlier=wall.toZonedDateTime(timeZone,{disambiguation:'earlier'});
  const later=wall.toZonedDateTime(timeZone,{disambiguation:'later'});
  const choices=[earlier,later].filter((v,i,all)=>v.toPlainDateTime().equals(wall)&&all.findIndex(o=>o.epochNanoseconds===v.epochNanoseconds)===i);
  if(!choices.length) throw new LocalTimeError('LOCAL_TIME_GAP');
  if(!input.offset && choices.length>1) throw new LocalTimeError('LOCAL_TIME_AMBIGUOUS',choices.map(v=>v.offset));
  const selected=input.offset?choices.find(v=>v.offset===input.offset):choices[0];
  if(!selected) throw new LocalTimeError('OFFSET_MISMATCH',choices.map(v=>v.offset));
  return selected.toInstant();
}
export function resolveBookingInterval(fields:BookingFields) {
  const start=resolveLocal(fields.start,fields.zone),end=resolveLocal(fields.end,fields.zone);
  const duration=end.epochMilliseconds-start.epochMilliseconds;
  if(duration<15*60_000||duration>7*24*3600_000) throw new LocalTimeError('VALIDATION_ERROR');
  return {startAt:start.toString({smallestUnit:'second'}),endAt:end.toString({smallestUnit:'second'})};
}
export function intervalsOverlap(a:{startAt:string;endAt:string},b:{startAt:string;endAt:string}):boolean {
  return Temporal.Instant.compare(a.startAt,b.endAt)<0 && Temporal.Instant.compare(b.startAt,a.endAt)<0;
}
