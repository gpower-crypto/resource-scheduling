import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
test('real PostgreSQL exclusion, touching intervals, and tenant FK',async()=>{
 const db=new pg.Pool({connectionString:process.env.DATABASE_URL,max:4});
 const w=randomUUID(),r=randomUUID(),actor='test-'+randomUUID();
 try{
  await db.query('INSERT INTO workspace(id,name,default_zone) VALUES($1,$2,$3)',[w,'Migration test','UTC']);
  await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$1,$2,true,now(),now())',[actor,actor+'@example.invalid']);
  await db.query('INSERT INTO membership(workspace_id,user_id,role) VALUES($1,$2,$3)',[w,actor,'SCHEDULER']);
  await db.query('INSERT INTO resource(workspace_id,id,group_name,name,zone) VALUES($1,$2,$3,$4,$5)',[w,r,'Rooms','A','UTC']);
  const insert=(client,id,start,end)=>client.query("INSERT INTO booking(workspace_id,id,resource_id,title,start_at,end_at,entry_zone,created_by,updated_by) VALUES($1,$2,$3,'Test',$4,$5,'UTC',$6,$6)",[w,id,r,start,end,actor]);
  const a=await db.connect(),b=await db.connect();
  try{
   await a.query('BEGIN');await b.query('BEGIN');
   await insert(a,randomUUID(),'2026-12-21T09:00Z','2026-12-21T10:00Z');
   const competing=insert(b,randomUUID(),'2026-12-21T09:30Z','2026-12-21T10:30Z').then(()=>null,e=>e);
   await a.query('COMMIT');
   const err=await competing;assert.equal(err?.code,'23P01');
   await b.query('ROLLBACK');
   await insert(db,randomUUID(),'2026-12-21T10:00Z','2026-12-21T11:00Z');
   assert.equal((await db.query('SELECT count(*)::int AS n FROM booking WHERE workspace_id=$1',[w])).rows[0].n,2);
   await assert.rejects(db.query("INSERT INTO booking(workspace_id,id,resource_id,title,start_at,end_at,entry_zone,created_by,updated_by) VALUES($1,$2,$3,'Test','2026-12-21T12:00Z','2026-12-21T13:00Z','UTC',$4,$4)",[w,randomUUID(),randomUUID(),actor]),e=>e.code==='23503');
  }finally{await a.query('ROLLBACK').catch(()=>{});await b.query('ROLLBACK').catch(()=>{});a.release();b.release();}
 }finally{
  await db.query('DELETE FROM booking WHERE workspace_id=$1',[w]);await db.query('DELETE FROM resource WHERE workspace_id=$1',[w]);await db.query('DELETE FROM membership WHERE workspace_id=$1',[w]);await db.query('DELETE FROM workspace WHERE id=$1',[w]);await db.query('DELETE FROM "user" WHERE id=$1',[actor]);await db.end();
 }
});
