import {test} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {createServer} from 'node:http';import pg from 'pg';import {runOnce} from '../../apps/worker/src/worker.mjs';
const W='10000000-0000-4000-8000-000000000001',R='20000000-0000-4000-8000-000000000001';
test('HTTP fixture + PostgreSQL durable full/incremental/410 and unsupported state',async()=>{
 const pool=new pg.Pool({connectionString:process.env.DATABASE_URL}),connection=randomUUID(),mapping=randomUUID();const requests=[];let responses=[];
 const server=createServer((req,res)=>{requests.push(req.url);const x=responses.shift();res.writeHead(x?.status??500,{'Content-Type':'application/json'});res.end(JSON.stringify(x?.body??{}));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const transport=async({url,token,timeoutMs})=>{const u=new URL(url);const r=await fetch(origin+u.pathname+u.search,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(timeoutMs)});return {status:r.status,body:await r.json(),retryAfter:r.headers.get('Retry-After')};};
 const opts={transport,credentialProvider:()=>({getAccessToken:async()=> 'fixture-only',refreshAccessToken:async()=> 'fixture-only'})};
 const state=async()=>(await pool.query('SELECT state,sync_token FROM calendar_mapping WHERE workspace_id=$1 AND id=$2',[W,mapping])).rows[0];
 const events=async()=>(await pool.query('SELECT provider_event_id,kind FROM external_event WHERE workspace_id=$1 AND mapping_id=$2 ORDER BY provider_event_id',[W,mapping])).rows;
 const due=()=>pool.query('UPDATE calendar_mapping SET next_attempt_at=now() WHERE workspace_id=$1 AND id=$2',[W,mapping]);
 const busy={id:'busy',status:'confirmed',start:{dateTime:'2026-12-21T01:30:00Z'},end:{dateTime:'2026-12-21T02:30:00Z'}},ok=body=>({status:200,body});
 try{
 await pool.query('INSERT INTO calendar_connection(workspace_id,id,encrypted_refresh_token) VALUES($1,$2,$3)',[W,connection,Buffer.from('fixture')]);await pool.query('INSERT INTO calendar_mapping(workspace_id,id,resource_id,connection_id,calendar_id,calendar_zone) VALUES($1,$2,$3,$4,$5,$6)',[W,mapping,R,connection,'fixture@example.invalid','Asia/Singapore']);
 responses=[ok({items:[busy],nextPageToken:'p'}),ok({items:[],nextSyncToken:'t1'})];assert.equal((await runOnce(pool,opts)).state,'PUBLISHED');assert.deepEqual(await state(),{state:'READY',sync_token:'t1'});assert.deepEqual(await events(),[{provider_event_id:'busy',kind:'TIMED'}]);assert.equal((await pool.query('SELECT count(*)::int n FROM external_collision WHERE workspace_id=$1 AND resource_id=$2',[W,R])).rows[0].n,1);
 await due();responses=[ok({items:[{id:'busy',status:'cancelled'}],nextSyncToken:'t2'})];assert.equal((await runOnce(pool,opts)).state,'PUBLISHED');assert.deepEqual(await events(),[]);assert.equal(requests.at(-1).includes('syncToken=t1'),true);
 await due();responses=[{status:410,body:{}}];assert.equal((await runOnce(pool,opts)).reason,'TOKEN_INVALID');assert.deepEqual(await state(),{state:'RESYNC_REQUIRED',sync_token:null});
 await due();responses=[ok({items:[busy],nextPageToken:'p'}),{status:500,body:{}}];assert.equal((await runOnce(pool,opts)).state,'FAILED');assert.deepEqual(await events(),[]);assert.equal((await state()).sync_token,null);
 await due();responses=[ok({items:[{...busy,recurrence:['RRULE:FREQ=WEEKLY']}],nextSyncToken:'t3'})];assert.equal((await runOnce(pool,opts)).state,'PUBLISHED');assert.equal((await state()).state,'UNSUPPORTED');
 await due();responses=[ok({items:[{id:'busy',status:'cancelled'}],nextSyncToken:'t4'})];assert.equal((await runOnce(pool,opts)).state,'PUBLISHED');assert.equal((await state()).state,'READY');
 await due();responses=[{status:429,body:{}}];assert.equal((await runOnce(pool,opts)).reason,'RETRYABLE');assert.equal((await state()).state,'RETRYING');assert.equal((await state()).sync_token,'t4');
 await due();responses=[{status:401,body:{}},{status:401,body:{}}];assert.equal((await runOnce(pool,opts)).reason,'AUTH_REQUIRED');assert.deepEqual(await state(),{state:'AUTH_REQUIRED',sync_token:null});assert.deepEqual(await events(),[]);
 }finally{await pool.query('DELETE FROM calendar_mapping WHERE workspace_id=$1 AND id=$2',[W,mapping]);await pool.query('DELETE FROM calendar_connection WHERE workspace_id=$1 AND id=$2',[W,connection]);await pool.end();await new Promise(r=>server.close(r));}
});
