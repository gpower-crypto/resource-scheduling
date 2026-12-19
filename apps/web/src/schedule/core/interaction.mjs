// Independent, dependency-free scheduling interaction core.
// This is candidate behavior, not a browser implementation. The typed adapter is added at integration.
export function compareRevision(a,b){if(!/^(0|[1-9]\d*)$/.test(a)||!/^(0|[1-9]\d*)$/.test(b))throw new TypeError('Invalid decimal revision');return BigInt(a)<BigInt(b)?-1:BigInt(a)>BigInt(b)?1:0;}

export function acceptSnapshot(previous,incoming){return previous&&compareRevision(previous.revision,incoming.revision)>0?previous:incoming;}

export function addOperation(operations,op){if(operations.some(x=>x.key===op.key||x.bookingId===op.bookingId))throw new Error('Unresolved operation already exists');return [...operations,{...op,status:'pending'}];}

export function updateOperation(operations,key,event){
 const existing=operations.find(x=>x.key===key);if(!existing)return operations;
 if(event.kind==='rejected'){if(existing.status==='acknowledged')throw new Error('Contradictory rejection of acknowledged operation');return operations.filter(x=>x.key!==key);}
 if(event.kind==='unknown'){if(existing.status==='acknowledged')return operations;return operations.map(x=>x.key===key?{...x,status:'unknown'}:x);}
 if(event.kind==='committed'){if(event.booking.id!==existing.bookingId)throw new Error('Receipt booking mismatch');if(existing.status==='acknowledged'&&compareRevision(existing.receiptRevision,event.revision)!==0)throw new Error('Inconsistent receipt revision');return operations.map(x=>x.key===key?{...x,status:'acknowledged',receiptRevision:event.revision,canonical:event.booking}:x);}
 throw new TypeError('Unknown operation event');
}

export function overlaps(a,b){return a.startMs<b.endMs&&b.startMs<a.endMs;}

export function projectSchedule(snapshot,operations,range){
 const authoritative=new Map(snapshot.bookings.map(b=>[b.id,b]));
 const displayed=new Map(authoritative);
 const drafts=[];
 const inRange=b=>range.resourceIds.includes(b.resourceId)&&overlaps({startMs:Date.parse(b.startAt),endMs:Date.parse(b.endAt)},range);
 for(const op of operations){
  if(op.status==='acknowledged'&&compareRevision(snapshot.revision,op.receiptRevision)>=0)continue;
  const current=authoritative.get(op.bookingId);
  const draft=op.status==='acknowledged'?op.canonical:op.proposal;
  const newer=Boolean(current&&op.expectedVersion&&compareRevision(current.version,op.expectedVersion)>0);
  // An unresolved move/edit never masks a known newer entity. A cancellation
  // never hides a booked interval before acknowledgment. Show intent separately.
  if(op.status!=='acknowledged'&&(newer||op.kind==='cancel')){
   if(draft&&inRange(draft))drafts.push({booking:draft,status:op.status,key:op.key,changedOnServer:newer,kind:op.kind});
   else if(current&&inRange(current))drafts.push({booking:current,status:op.status,key:op.key,changedOnServer:newer,kind:op.kind});
   continue;
  }
  displayed.delete(op.bookingId);
  if(draft&&draft.state!=='CANCELLED'&&inRange(draft)){
   if(op.status==='acknowledged')displayed.set(draft.id,draft);
   else drafts.push({booking:draft,status:op.status,key:op.key,changedOnServer:false,kind:op.kind});
  }
 }
 return {bookings:[...displayed.values()].filter(inRange),drafts};
}

export function pruneAcknowledged(operations,minimumFreshRevision){
 // Caller supplies minimum revision of all retained schedule queries, including
 // inactive cached ranges; never prune merely because one range caught up.
 return operations.filter(x=>x.status!=='acknowledged'||compareRevision(minimumFreshRevision,x.receiptRevision)<0);
}

export function clipInterval(interval,window,pixelsPerMinute){
 if(!Number.isFinite(pixelsPerMinute)||pixelsPerMinute<=0||window.endMs<=window.startMs||interval.endMs<=interval.startMs)throw new RangeError('Invalid geometry');
 const start=Math.max(interval.startMs,window.startMs),end=Math.min(interval.endMs,window.endMs);
 if(start>=end)return null;
 return {left:(start-window.startMs)/60000*pixelsPerMinute,width:(end-start)/60000*pixelsPerMinute,continuesBefore:interval.startMs<window.startMs,continuesAfter:interval.endMs>window.endMs};
}

export function instantAtPixel(x,window,pixelsPerMinute,stepMinutes=15){
 if(!Number.isFinite(x)||!Number.isFinite(pixelsPerMinute)||pixelsPerMinute<=0||!Number.isFinite(stepMinutes)||stepMinutes<=0||window.endMs<=window.startMs)throw new RangeError('Invalid geometry');
 const tick=stepMinutes*60000;
 return Math.max(window.startMs,Math.min(window.endMs,window.startMs+Math.round(x/pixelsPerMinute/stepMinutes)*tick));
}

export function makeAxis(window,zone,stepMinutes=15){
 if(!Number.isInteger(stepMinutes)||stepMinutes<=0||window.endMs<=window.startMs||window.endMs-window.startMs>80*3600000)throw new RangeError('Invalid axis range');
 const format=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'longOffset',year:'numeric',month:'2-digit',day:'2-digit'});
 const raw=[];
 for(let instant=window.startMs;instant<window.endMs;instant+=stepMinutes*60000){
  const p=Object.fromEntries(format.formatToParts(new Date(instant)).map(x=>[x.type,x.value]));
  const wall=`${p.hour}:${p.minute}`,date=`${p.year}-${p.month}-${p.day}`;
  raw.push({instant,wall,date,offset:p.timeZoneName});
 }
 const counts=new Map();
 for(const tick of raw){const key=tick.date+'T'+tick.wall;counts.set(key,(counts.get(key)||0)+1);}
 return raw.map(t=>({...t,label:counts.get(t.date+'T'+t.wall)>1?t.wall+' '+t.offset:t.wall,accessibleLabel:`${t.date}, ${t.wall}, ${t.offset}, ${zone}`}));
}

export function pointerToContent(pointer,viewport,scroll){
 return {x:pointer.clientX-viewport.left+scroll.left,y:pointer.clientY-viewport.top+scroll.top};
}

export function rowAtY(rows,y){
 let low=0,high=rows.length-1;
 while(low<=high){const mid=(low+high)>>1,row=rows[mid];if(y<row.top)high=mid-1;else if(y>=row.top+row.height)low=mid+1;else return row.resourceId??null;}
 return null;
}

export function edgeScrollSpeed(position,start,end,edge=48,maxSpeed=20){
 if(end<=start||edge<=0||maxSpeed<0)throw new RangeError('Invalid scroll region');
 const band=Math.min(edge,(end-start)/2);
 if(position<start+band)return -maxSpeed*Math.min(1,Math.max(0,(start+band-position)/band))**2;
 if(position>end-band)return maxSpeed*Math.min(1,Math.max(0,(position-(end-band))/band))**2;
 return 0;
}

export function proposeInterval(original,action){
 const step=15*60000,min=step,max=7*24*3600000;
 if(original.endMs-original.startMs<min||original.endMs-original.startMs>max)throw new RangeError('Original interval out of bounds');
 if(!Number.isInteger(action.deltaSteps))throw new TypeError('Integer snap steps required');
 const delta=action.deltaSteps*step;
 if(action.kind==='move')return {...original,resourceId:action.resourceId??original.resourceId,startMs:original.startMs+delta,endMs:original.endMs+delta};
 if(action.kind==='resizeStart')return {...original,startMs:Math.max(original.endMs-max,Math.min(original.endMs-min,original.startMs+delta))};
 if(action.kind==='resizeEnd')return {...original,endMs:Math.min(original.startMs+max,Math.max(original.startMs+min,original.endMs+delta))};
 throw new TypeError('Unknown interaction');
}

export function evaluateAvailability(candidate,resource,intervals,exceptId){
 if(!resource||resource.id!==candidate.resourceId||resource.archived)return {allowed:false,reason:'RESOURCE_UNAVAILABLE',conflicts:[]};
 // Unknown status is not confirmed availability. Unmapped is explicit local-only.
 if(resource.writeAllowed!==true)return {allowed:false,reason:'SYNC_UNAVAILABLE',conflicts:[]};
 if(!Number.isFinite(candidate.startMs)||!Number.isFinite(candidate.endMs)||candidate.endMs-candidate.startMs<15*60000||candidate.endMs-candidate.startMs>7*24*3600000)return {allowed:false,reason:'INVALID_INTERVAL',conflicts:[]};
 const conflicts=intervals.filter(i=>i.resourceId===candidate.resourceId&&i.id!==exceptId&&overlaps(i,candidate));
 return {allowed:conflicts.length===0,reason:conflicts.length?'OVERLAP':null,conflicts:conflicts.map(i=>i.id)};
}

export function nextFreeSlot(candidate,resource,intervals,window,exceptId){
 const step=15*60000,duration=candidate.endMs-candidate.startMs;
 if(duration<step||duration>7*24*3600000||resource?.writeAllowed!==true||resource.archived)return null;
 let cursor=window.startMs+Math.max(0,Math.ceil((candidate.startMs-window.startMs)/step))*step;
 while(cursor+duration<=window.endMs){
  const proposal={...candidate,startMs:cursor,endMs:cursor+duration};
  if(evaluateAvailability(proposal,resource,intervals,exceptId).allowed)return proposal;
  cursor+=step;
 }
 return null;
}

export function navigateGrid(current,command,rows,ticks){
 if(!rows.length||!ticks.length)return null;
 const row=Math.max(0,rows.indexOf(current.resourceId)),column=Math.max(0,ticks.indexOf(current.instant));
 let r=row,c=column;
 switch(command){
  case 'ArrowLeft':c--;break;case 'ArrowRight':c++;break;
  case 'ArrowUp':r--;break;case 'ArrowDown':r++;break;
  case 'Home':c=0;break;case 'End':c=ticks.length-1;break;
  case 'ControlHome':r=0;c=0;break;case 'ControlEnd':r=rows.length-1;c=ticks.length-1;break;
  default:return null;
 }
 r=Math.max(0,Math.min(rows.length-1,r));c=Math.max(0,Math.min(ticks.length-1,c));
 return {resourceId:rows[r],instant:ticks[c]};
}

export function focusFallback(target,visibleRows,ticks){
 if(!visibleRows.length||!ticks.length)return null;
 const row=visibleRows.includes(target.resourceId)?target.resourceId:visibleRows[Math.max(0,Math.min(visibleRows.length-1,target.previousRowIndex??0))];
 let instant=ticks[0];
 for(const t of ticks)if(Math.abs(t-target.instant)<Math.abs(instant-target.instant))instant=t;
 return {resourceId:row,instant};
}

export function availabilityIntervals(snapshot,operations){
  // Rendering may mask an original bar during a drag. Availability must not.
  // Only a confirmed receipt can release the old interval before a refetch.
  const base = new Map(snapshot.bookings.map(b=>[b.id,b]));
  const provisional=[];
  for(const op of operations){
    if(op.status==='acknowledged'){
      if(BigInt(snapshot.revision)>=BigInt(op.receiptRevision))continue;
      base.delete(op.bookingId);
      if(op.canonical?.state==='ACTIVE')base.set(op.bookingId,op.canonical);
    }else if(op.kind!=='cancel'&&op.proposal?.state==='ACTIVE'){
      provisional.push(op.proposal);
    }
  }
  const asInterval=(b,p)=>({id:b.id,resourceId:b.resourceId,startMs:Date.parse(b.startAt),endMs:Date.parse(b.endAt),provisional:p});
  return [...[...base.values()].filter(b=>b.state==='ACTIVE').map(b=>asInterval(b,false)),...provisional.map(b=>asInterval(b,true))];
}
