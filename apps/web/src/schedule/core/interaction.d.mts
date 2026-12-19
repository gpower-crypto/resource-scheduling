export type Revision = string;
export interface Interval { startMs:number;endMs:number }
export interface Window extends Interval { resourceIds:string[] }
export interface Booking {id:string;resourceId:string;title:string;entryZone:string;startAt:string;endAt:string;version:string;state:'ACTIVE'|'CANCELLED';createdBy:string;updatedBy:string;updatedAt:string}
export interface Snapshot {revision:Revision;bookings:Booking[]}
export interface Operation {key:string;bookingId:string;kind:'create'|'edit'|'cancel';expectedVersion?:string;proposal:Booking;status:'pending'|'unknown'|'acknowledged';receiptRevision?:Revision;canonical?:Booking}
export type OperationEvent={kind:'unknown'|'rejected'}|{kind:'committed';revision:Revision;booking:Booking};
export interface ResourceAvailability {id:string;archived?:boolean;writeAllowed?:boolean}
export interface Candidate extends Interval {resourceId:string}
export interface Busy extends Candidate {id:string}
export function compareRevision(a:Revision,b:Revision):-1|0|1;
export function acceptSnapshot<T extends Snapshot>(previous:T|undefined,incoming:T):T;
export function addOperation(operations:Operation[],op:Omit<Operation,'status'>):Operation[];
export function updateOperation(operations:Operation[],key:string,event:OperationEvent):Operation[];
export function overlaps(a:Interval,b:Interval):boolean;
export function projectSchedule(snapshot:Snapshot,operations:Operation[],range:Window):{bookings:Booking[];drafts:{booking:Booking;status:Operation['status'];key:string;changedOnServer:boolean;kind:Operation['kind']}[]};
export function pruneAcknowledged(operations:Operation[],minimumFreshRevision:Revision):Operation[];
export function clipInterval(interval:Interval,window:Interval,pixelsPerMinute:number):{left:number;width:number;continuesBefore:boolean;continuesAfter:boolean}|null;
export function instantAtPixel(x:number,window:Interval,pixelsPerMinute:number,stepMinutes?:number):number;
export function makeAxis(window:Interval,zone:string,stepMinutes?:number):{instant:number;wall:string;date:string;offset:string;label:string;accessibleLabel:string}[];
export function pointerToContent(pointer:{clientX:number;clientY:number},viewport:{left:number;top:number},scroll:{left:number;top:number}):{x:number;y:number};
export function rowAtY(rows:{top:number;height:number;resourceId:string|null}[],y:number):string|null;
export function edgeScrollSpeed(position:number,start:number,end:number,edge?:number,maxSpeed?:number):number;
export function proposeInterval<T extends Candidate>(original:T,action:{kind:'move'|'resizeStart'|'resizeEnd';deltaSteps:number;resourceId?:string}):T;
export function evaluateAvailability(candidate:Candidate,resource:ResourceAvailability|undefined,intervals:Busy[],exceptId?:string):{allowed:boolean;reason:string|null;conflicts:string[]};
export function nextFreeSlot<T extends Candidate>(candidate:T,resource:ResourceAvailability,intervals:Busy[],window:Interval,exceptId?:string):T|null;
export function navigateGrid(current:{resourceId:string;instant:number},command:string,rows:string[],ticks:number[]):{resourceId:string;instant:number}|null;
export function focusFallback(target:{resourceId:string;instant:number;previousRowIndex?:number},visibleRows:string[],ticks:number[]):{resourceId:string;instant:number}|null;

export function availabilityIntervals(snapshot:Snapshot,operations:Operation[]):(Busy & {provisional:boolean})[];
