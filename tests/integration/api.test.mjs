import {test} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {createServer} from '../../apps/api/src/server.mjs';import {pool} from '../../apps/api/src/auth/config.mjs';
const W='10000000-0000-4000-8000-000000000001',R='20000000-0000-4000-8000-000000000002',OTHER='10000000-0000-4000-8000-000000000002';
test('real session, tenant isolation, concurrency, receipts, version and sync guard',async()=>{
 const app=await createServer();await app.ready();const origin=process.env.APP_ORIGIN;
 const login=async(name)=>{const r=await app.inject({method:'POST',url:'/api/auth/sign-in/email',headers:{origin,'content-type':'application/json'},payload:{email:name+'@example.invalid',password:process.env.SEED_PASSWORD}});assert.equal(r.statusCode,200,r.body);const cookie=[r.headers['set-cookie']].flat().map(x=>x.split(';')[0]).join('; ');const me=await app.inject({url:'/api/v1/me',headers:{cookie}});assert.equal(me.statusCode,200,me.body);return {cookie,csrf:me.json().csrfToken};};
 const req=(actor,method,path,body,key,version)=>app.inject({method,url:'/api/v1/workspaces/'+path,headers:{cookie:actor.cookie,origin,'x-csrf-token':actor.csrf,...(key?{'idempotency-key':key}:{}),...(version?{'if-match':'"'+version+'"'}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},...(body!==undefined?{payload:body}:{})});
 try{
 const a=await login('seed-admin'),b=await login('seed-scheduler'),viewer=await login('seed-viewer'),other=await login('seed-other');
 assert.equal((await app.inject({url:'/api/v1/me'})).statusCode,401);assert.equal((await req(other,'GET',W+'/resources')).statusCode,404);assert.equal((await req(a,'GET',OTHER+'/resources')).statusCode,404);
 const fields={resourceId:R,title:'Concurrent test',zone:'Asia/Singapore',start:{local:'2026-12-21T11:00'},end:{local:'2026-12-21T12:00'}};
 const x={...fields,id:randomUUID()},y={...fields,id:randomUUID()},kx=randomUUID(),ky=randomUUID();
 assert.equal((await req(viewer,'POST',W+'/bookings',x,randomUUID())).statusCode,403);
 const [r1,r2]=await Promise.all([req(a,'POST',W+'/bookings',x,kx),req(b,'POST',W+'/bookings',y,ky)]);assert.deepEqual([r1.statusCode,r2.statusCode].sort(),[201,409],[r1.body,r2.body].join('\n'));
 const winner=r1.statusCode===201?{actor:a,key:kx,body:x,res:r1}:{actor:b,key:ky,body:y,res:r2};
 const replay=await req(winner.actor,'POST',W+'/bookings',winner.body,winner.key);assert.deepEqual(replay.json(),winner.res.json());
 assert.equal((await req(winner.actor,'POST',W+'/bookings',{...winner.body,title:'changed'},winner.key)).statusCode,409);const receipt=await req(winner.actor,'GET',W+'/operations/'+winner.key);assert.equal(receipt.statusCode,200,receipt.body);assert.equal(receipt.json().state,'COMMITTED',receipt.body);assert.equal((await req(winner.actor===a?b:a,'GET',W+'/operations/'+winner.key)).statusCode,404);
 const path=W+'/bookings/'+winner.body.id;
 const upd=await req(a,'PATCH',path,{...fields,title:'Updated'},randomUUID(),'1');assert.equal(upd.statusCode,200,upd.body);
 const stale=await req(b,'PATCH',path,{...fields,title:'Stale'},randomUUID(),'1');assert.equal(stale.statusCode,412,stale.body);assert.equal(stale.json().details.current.title,'Updated');
 const cancel=await req(a,'POST',path+'/cancel',{},randomUUID(),'2');assert.equal(cancel.statusCode,200,cancel.body);
 const snap=await req(a,'GET',W+'/schedule?from=2026-12-21T00:00:00Z&to=2026-12-22T00:00:00Z');assert.equal(snap.statusCode,200,snap.body);assert.equal(snap.json().bookings.some(x=>x.id===winner.body.id),false);
 assert.equal((await req(other,'GET',W+'/bookings/'+winner.body.id)).statusCode,404);
 const invalid=await app.inject({method:'POST',url:'/api/v1/workspaces/'+W+'/bookings',headers:{cookie:a.cookie,origin:'https://foreign.invalid','content-type':'application/json'},payload:x});assert.equal(invalid.statusCode,403);
 const connection=randomUUID(),mapping=randomUUID();await pool.query('INSERT INTO calendar_connection(workspace_id,id,encrypted_refresh_token) VALUES($1,$2,$3)',[W,connection,Buffer.from('fixture')]);await pool.query('INSERT INTO calendar_mapping(workspace_id,id,resource_id,connection_id,calendar_id,calendar_zone) VALUES($1,$2,$3,$4,$5,$6)',[W,mapping,R,connection,'test@example.invalid','Asia/Singapore']);
 try{const blocked=await req(a,'POST',W+'/bookings',{...fields,id:randomUUID()},randomUUID());assert.equal(blocked.statusCode,409,blocked.body);assert.equal(blocked.json().code,'SYNC_UNAVAILABLE');}finally{await pool.query('DELETE FROM calendar_mapping WHERE workspace_id=$1 AND id=$2',[W,mapping]);await pool.query('DELETE FROM calendar_connection WHERE workspace_id=$1 AND id=$2',[W,connection]);}
 }finally{await app.close();await pool.end();}
});
