import {randomUUID} from 'node:crypto';
import {hashPassword} from 'better-auth/crypto';
import {pool} from '../apps/api/src/auth/config.mjs';
if(process.env.NODE_ENV==='production'||!process.env.SEED_PASSWORD||process.env.SEED_PASSWORD.length<12)throw Error('Local seed requires SEED_PASSWORD (12+ characters); forbidden in production');
const db=await pool.connect();
const w='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
const rid=i=>'20000000-0000-4000-8000-'+String(i).padStart(12,'0');
try{await db.query('BEGIN');await db.query("INSERT INTO workspace(id,name,default_zone) VALUES($1,'Northline Studio','Asia/Singapore'),($2,'Other workspace','UTC') ON CONFLICT DO NOTHING",[w,other]);
for(const [id,name,role,workspace] of [['seed-admin','Alex','ADMIN',w],['seed-scheduler','Morgan','SCHEDULER',w],['seed-viewer','Sam','VIEWER',w],['seed-other','Taylor','ADMIN',other]]){
 const email=id+'@example.invalid',password=await hashPassword(process.env.SEED_PASSWORD);
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now(),now()) ON CONFLICT(id) DO NOTHING',[id,name,email]);
 await db.query('INSERT INTO account(id,"userId","accountId","providerId",password,"createdAt","updatedAt") SELECT $1,$2,$2,\'credential\',$3,now(),now() WHERE NOT EXISTS (SELECT 1 FROM account WHERE "userId"=$2 AND "providerId"=\'credential\')',[randomUUID(),id,password]);
 await db.query('INSERT INTO membership(workspace_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[workspace,id,role]);
}
for(const [i,name,group] of [[1,'Studio A','Studios'],[2,'Studio B','Studios'],[3,'Camera kit','Equipment'],[4,'Edit suite','Equipment'],[5,'Review room','Meeting rooms']])await db.query("INSERT INTO resource(workspace_id,id,name,group_name,zone) VALUES($1,$2,$3,$4,'Asia/Singapore') ON CONFLICT DO NOTHING",[w,rid(i),name,group]);
await db.query("INSERT INTO resource(workspace_id,id,name,group_name,zone) VALUES($1,$2,'Private room','Rooms','UTC') ON CONFLICT DO NOTHING",[other,rid(6)]);
await db.query("INSERT INTO booking(workspace_id,id,resource_id,title,start_at,end_at,entry_zone,created_by,updated_by) VALUES($1,'30000000-0000-4000-8000-000000000001',$2,'Product photography','2026-12-21T01:00Z','2026-12-21T02:00Z','Asia/Singapore','seed-admin','seed-admin') ON CONFLICT DO NOTHING",[w,rid(1)]);
await db.query('COMMIT');console.log('Seeded two synthetic workspaces and four roles');
}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();await pool.end();}
