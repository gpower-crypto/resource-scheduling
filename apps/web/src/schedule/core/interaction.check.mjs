import { compareRevision, acceptSnapshot, addOperation, updateOperation, overlaps, projectSchedule, pruneAcknowledged, clipInterval, instantAtPixel, makeAxis, pointerToContent, rowAtY, edgeScrollSpeed, proposeInterval, evaluateAvailability, nextFreeSlot, navigateGrid, focusFallback } from './interaction.mjs';
function assertEqual(actual,expected,message){
 if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error(message+': '+JSON.stringify(actual)+' != '+JSON.stringify(expected));
}
function runInteractionChecks(){
 const passed=[],check=(name,fn)=>{fn();passed.push(name);};
 const minute=60000,hour=60*minute;
 const base=Date.parse('2026-12-21T01:00:00Z'),window={startMs:base,endMs:base+8*hour};
 const b=(id,resourceId,start,end,version='1')=>({id,resourceId,startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString(),version,state:'ACTIVE'});
 const a=b('a','r',base,base+hour),other=b('b','r',base+2*hour,base+3*hour);
 const snapshot={revision:'8',bookings:[a,other]},range={...window,resourceIds:['r','s']};
 const moved=b('a','s',base+hour,base+2*hour),resized=b('b','r',base+2*hour,base+4*hour);
 let ops=addOperation([], {key:'opA',bookingId:'a',kind:'edit',expectedVersion:'1',proposal:moved});
 ops=addOperation(ops,{key:'opB',bookingId:'b',kind:'edit',expectedVersion:'1',proposal:resized});
 check('decimal revision ordering, stale snapshot ignored',()=>{assertEqual(compareRevision('100','99'),1,'revision');assertEqual(acceptSnapshot(snapshot,{revision:'7',bookings:[]}),snapshot,'stale');});
 check('pending overlays move across resource and do not mutate snapshot',()=>{const p=projectSchedule(snapshot,ops,range);assertEqual(p.bookings,[],'masked originals');assertEqual(p.drafts.map(x=>x.booking),[moved,resized],'pending drafts');assertEqual(snapshot.bookings,[a,other],'base untouched');});
 check('rejection removes one operation, retains independent edit',()=>{const p=projectSchedule(snapshot,updateOperation(ops,'opA',{kind:'rejected'}),range);assertEqual(p.bookings,[a],'original restored');assertEqual(p.drafts.map(x=>x.key),['opB'],'independent draft');});
 check('concurrent authoritative version not masked by unknown draft',()=>{const latest=b('a','r',base+hour,base+2*hour,'2');const p=projectSchedule({revision:'9',bookings:[latest,other]},updateOperation(ops,'opA',{kind:'unknown'}),range);assertEqual(p.bookings,[latest],'newer row');assertEqual(p.drafts[0].changedOnServer,true,'stale edit marked');});
 check('acknowledged receipt overlay survives stale query but never overwrites newer snapshot',()=>{const canon={...moved,version:'2'},next=updateOperation(ops,'opA',{kind:'committed',revision:'10',booking:canon});assertEqual(projectSchedule(snapshot,next,range).bookings,[canon],'ack projection');assertEqual(projectSchedule({revision:'11',bookings:[other]},next,range).bookings,[],'later deletion not resurrected');assertEqual(pruneAcknowledged(next,'9').length,2,'range not yet caught up');assertEqual(pruneAcknowledged(next,'10').length,1,'ack pruned only after all caches fresh');});
 check('unknown cancellation preserves confirmed interval',()=>{const o=addOperation([],{key:'c',bookingId:'a',kind:'cancel',expectedVersion:'1',proposal:a});const p=projectSchedule(snapshot,updateOperation(o,'c',{kind:'unknown'}),range);assertEqual(p.bookings,[a,other],'not falsely free');assertEqual(p.drafts[0].kind,'cancel','cancel pending');});
 check('half-open boundary and clipping',()=>{assertEqual(overlaps({startMs:0,endMs:10},{startMs:10,endMs:20}),false,'touching');assertEqual(clipInterval({startMs:base-hour,endMs:base+hour},window,2),{left:0,width:120,continuesBefore:true,continuesAfter:false},'clipping');});
 check('pointer geometry uses scroll and resource hit test',()=>{assertEqual(pointerToContent({clientX:300,clientY:200},{left:100,top:40},{left:60,top:80}),{x:260,y:240},'scroll');assertEqual(rowAtY([{top:0,height:40,resourceId:null},{top:40,height:60,resourceId:'r'}],40),'r','boundary');assertEqual(rowAtY([{top:0,height:40,resourceId:null}],10),null,'group row');assertEqual(instantAtPixel(32,window,2),base+15*minute,'snap');});
 check('movement keeps elapsed duration and resize obeys bounds',()=>{const o={resourceId:'r',startMs:base,endMs:base+hour};assertEqual(proposeInterval(o,{kind:'move',deltaSteps:4,resourceId:'s'}),{resourceId:'s',startMs:base+hour,endMs:base+2*hour},'move');assertEqual(proposeInterval(o,{kind:'resizeStart',deltaSteps:9}).startMs,base+45*minute,'clamp');assertEqual(proposeInterval(o,{kind:'resizeEnd',deltaSteps:-9}).endMs,base+15*minute,'clamp end');});
 check('stale and unknown provider status fail closed; adjacent bookings allowed',()=>{const c={resourceId:'r',startMs:base,endMs:base+hour},busy=[{id:'existing',resourceId:'r',startMs:base+hour,endMs:base+2*hour}];assertEqual(evaluateAvailability(c,{id:'r',writeAllowed:false},busy).reason,'SYNC_UNAVAILABLE','stale');assertEqual(evaluateAvailability(c,{id:'r'},busy).allowed,false,'unknown');assertEqual(evaluateAvailability(c,{id:'r',writeAllowed:true},busy).allowed,true,'touching');assertEqual(evaluateAvailability(c,{id:'r',writeAllowed:true},[{...busy[0],startMs:base+59*minute}]).allowed,false,'one minute');});
 check('next free suggestion skips collision without committing',()=>{const c={resourceId:'r',startMs:base,endMs:base+hour};assertEqual(nextFreeSlot(c,{id:'r',writeAllowed:true},[{id:'x',resourceId:'r',startMs:base,endMs:base+2*hour}],window)?.startMs,base+2*hour,'next slot');assertEqual(nextFreeSlot(c,{id:'r',writeAllowed:false},[],window),null,'stale');});
 check('DST real-instant axis 23/25h and repeated offset labels',()=>{const spring=makeAxis({startMs:Date.parse('2026-03-08T05:00:00Z'),endMs:Date.parse('2026-03-09T04:00:00Z')},'America/New_York');const fall=makeAxis({startMs:Date.parse('2026-11-01T04:00:00Z'),endMs:Date.parse('2026-11-02T05:00:00Z')},'America/New_York');assertEqual(spring.length,92,'23h');assertEqual(spring.filter(x=>x.wall.startsWith('02:')).length,0,'gap');assertEqual(fall.length,100,'25h');const repeated=fall.filter(x=>x.wall==='01:30');assertEqual(repeated.length,2,'repeat');assertEqual(repeated.map(x=>x.offset),['GMT-04:00','GMT-05:00'],'offset labels');});
 check('grid navigation and nearest focus fallback',()=>{assertEqual(navigateGrid({resourceId:'r',instant:0},'ArrowDown',['r','s'],[0,15,30]),{resourceId:'s',instant:0},'down');assertEqual(navigateGrid({resourceId:'r',instant:0},'ControlEnd',['r','s'],[0,15,30]),{resourceId:'s',instant:30},'end');assertEqual(focusFallback({resourceId:'deleted',previousRowIndex:1,instant:14},['r','s'],[0,15,30]),{resourceId:'s',instant:15},'fallback');assertEqual(focusFallback({resourceId:'r',instant:0},[],[0]),null,'empty');});
 check('auto-scroll ramps at edges and is zero centrally',()=>{assertEqual(edgeScrollSpeed(100,0,200),0,'center');assertEqual(edgeScrollSpeed(0,0,200),-20,'left');assertEqual(edgeScrollSpeed(200,0,200),20,'right');});
 return passed;
}
const passed=runInteractionChecks();
for(const name of passed) console.log('PASS '+name);
console.log(passed.length+' interaction core assertions passed');

import {availabilityIntervals} from './interaction.mjs';
function checkAvailabilityProjection(){
  const b=(id,resourceId,startAt,endAt)=>({id,resourceId,startAt,endAt,state:'ACTIVE'});
  const a=b('a','r','2026-12-21T01:00:00Z','2026-12-21T02:00:00Z');
  const moved=b('a','s','2026-12-21T02:00:00Z','2026-12-21T03:00:00Z');
  const snapshot={revision:'8',bookings:[a]};
  const pending={bookingId:'a',kind:'edit',status:'unknown',proposal:moved};
  const p=availabilityIntervals(snapshot,[pending]);
  if(p.length!==2||p[0].resourceId!=='r'||p[1].resourceId!=='s'||!p[1].provisional)throw Error('Pending move must retain original occupancy');
  const ack={...pending,status:'acknowledged',receiptRevision:'9',canonical:moved};
  const q=availabilityIntervals(snapshot,[ack]);
  if(q.length!==1||q[0].resourceId!=='s'||q[0].provisional)throw Error('Ack move must replace occupancy');
  const canceled={...ack,kind:'cancel',canonical:{...a,state:'CANCELLED'}};
  if(availabilityIntervals(snapshot,[canceled]).length!==0)throw Error('Committed cancellation must release occupancy');
  if(availabilityIntervals({revision:'10',bookings:[a]},[ack])[0].resourceId!=='r')throw Error('Later snapshot must win');
  if(availabilityIntervals(snapshot,[{...pending,kind:'cancel'}]).length!==1)throw Error('Unknown cancellation must remain occupied');
  return ['pending/unknown moves preserve both authoritative and provisional occupancy','committed move/cancel updates occupancy until authoritative snapshot catches up','later snapshot wins and unknown cancellation remains occupied'];
}
for(const name of checkAvailabilityProjection()) console.log('PASS '+name);
