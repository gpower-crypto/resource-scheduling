import Fastify from 'fastify';
import { createHmac,timingSafeEqual } from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {auth,pool} from './auth/config.mjs';
import * as d from './domain.mjs';
const origin=new URL(process.env.APP_ORIGIN).origin;
const secret=process.env.AUTH_SECRET;
const csrf=session=>createHmac('sha256',secret).update('csrf:'+session.id).digest('hex');
const headersOf=req=>{const h=new Headers(Object.entries(req.headers).flatMap(([k,v])=>Array.isArray(v)?v.map(x=>[k,x]):v===undefined?[]:[[k,String(v)]]));h.delete('x-forwarded-for');h.delete('x-real-ip');h.set('x-forwarded-for',req.ip);return h;};
export async function createServer(){
 const app=Fastify({logger:false,bodyLimit:32768,requestTimeout:15000});
 app.addHook('onSend',async(req,reply,payload)=>{reply.header('X-Content-Type-Options','nosniff').header('Referrer-Policy','same-origin').header('X-Frame-Options','DENY').header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'");if(req.url.startsWith('/api/'))reply.header('Cache-Control','no-store');return payload;});
 app.setErrorHandler((e,req,reply)=>{if(e instanceof d.Problem)return reply.code(e.status).type('application/problem+json').send(d.problemBody(e,req.id));if(e.statusCode&&e.statusCode<500)return reply.code(e.statusCode).send({requestId:req.id,code:'VALIDATION_ERROR',message:'Invalid request.'});console.error(JSON.stringify({requestId:req.id,event:'unexpected_api_error',code:e.code??'UNKNOWN'}));return reply.code(503).send({requestId:req.id,code:'UNAVAILABLE',message:'Request could not be completed.'});});
 app.route({method:['GET','POST'],url:'/api/auth/*',handler:async(req,reply)=>{
  if(req.method==='POST'&&req.headers.origin!==origin)d.fail(403,'FORBIDDEN','Invalid request origin.');
  const res=await auth.handler(new Request(new URL(req.url,origin),{method:req.method,headers:headersOf(req),body:req.method==='POST'?JSON.stringify(req.body??{}):undefined}));
  for(const [k,v] of res.headers)if(k!=='set-cookie'&&k!=='content-length'&&k!=='content-encoding')reply.header(k,v);const cookies=res.headers.getSetCookie();if(cookies.length)reply.header('set-cookie',cookies);return reply.code(res.status).send(Buffer.from(await res.arrayBuffer()));
 }});
 const rates=new Map();function limit(actor){const now=Date.now();if(rates.size>10000){for(const [k,v] of rates)if(v.until<=now)rates.delete(k);if(rates.size>10000)d.fail(429,'RATE_LIMITED','Too many active requests.');}let bucket=rates.get(actor);if(!bucket||bucket.until<=now){bucket={count:0,until:now+60000};rates.set(actor,bucket);}if(++bucket.count>180)d.fail(429,'RATE_LIMITED','Too many requests. Try again shortly.');}
 async function session(req){const s=await auth.api.getSession({headers:headersOf(req)});if(!s)d.fail(401,'UNAUTHENTICATED','Sign in to continue.');limit(s.user.id);if(!['GET','HEAD'].includes(req.method)){
 const token=req.headers['x-csrf-token'];if(req.headers.origin!==origin||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)||!timingSafeEqual(Buffer.from(token),Buffer.from(csrf(s.session))))d.fail(403,'FORBIDDEN','Invalid request origin or token.');}return s;}
 const route=(method,path,role,handler)=>app.route({method,url:'/api/v1/workspaces/:w'+path,handler:async(req,reply)=>{const s=await session(req);const result=await d.scoped(req.params.w,s.user.id,method!=='GET',role,(db,w)=>handler(db,req.params.w,s.user.id,req,w));if(result&&'status' in result&&'body' in result&&!('state' in result))return reply.code(result.status).send(result.body);return result;}});
 app.get('/api/v1/me',async req=>{const s=await session(req);const rows=(await pool.query('SELECT w.id,w.name,w.default_zone,m.role FROM membership m JOIN workspace w ON w.id=m.workspace_id WHERE m.user_id=$1 ORDER BY w.name',[s.user.id])).rows;return {user:{id:s.user.id,name:s.user.name},csrfToken:csrf(s.session),workspaces:rows.map(r=>({id:r.id,name:r.name,role:r.role,defaultZone:r.default_zone}))};});
 route('GET','/resources','READ',async(db,w)=>({resources:(await d.resources(db,w)).map(d.rshape)}));
 route('GET','/schedule','READ',(db,w,a,req,workspace)=>d.snapshot(db,w,workspace,req.query));
 route('GET','/bookings/:id','READ',async(db,w,a,req)=>d.bshape(await d.getBooking(db,w,req.params.id)));
 route('GET','/bookings/:id/history','READ',async(db,w,a,req)=>{await d.getBooking(db,w,req.params.id);let cursor=null;try{if(req.query.cursor)cursor=JSON.parse(Buffer.from(req.query.cursor,'base64url').toString());}catch{d.fail(422,'VALIDATION_ERROR','Invalid history cursor.');}if(cursor&&(!Array.isArray(cursor)||cursor.length!==2||!Number.isFinite(Date.parse(cursor[0]))))d.fail(422,'VALIDATION_ERROR','Invalid history cursor.');const rows=(await db.query('SELECT * FROM audit WHERE workspace_id=$1 AND entity_id=$2'+(cursor?' AND (occurred_at,id)<($3,$4)':'')+' ORDER BY occurred_at DESC,id DESC LIMIT 51',cursor?[w,req.params.id,cursor[0],d.id(cursor[1])]:[w,req.params.id])).rows;const last=rows[49];return {entries:rows.slice(0,50).map(x=>({id:x.id,kind:x.kind,actorId:x.actor_id,at:d.utc(x.occurred_at),before:x.before_state,after:x.after_state})),nextCursor:rows.length>50?Buffer.from(JSON.stringify([last.occurred_at.toISOString(),last.id])).toString('base64url'):null};});
 route('POST','/bookings','WRITE',(db,w,a,req)=>d.mutateBooking(db,w,a,req,'create'));
 route('PATCH','/bookings/:id','WRITE',(db,w,a,req)=>d.mutateBooking(db,w,a,req,'edit',req.params.id));
 route('POST','/bookings/:id/cancel','WRITE',(db,w,a,req)=>d.mutateBooking(db,w,a,req,'cancel',req.params.id));
 route('GET','/operations/:key','READ',async(db,w,a,req)=>{const r=(await db.query('SELECT status,body FROM mutation_receipt WHERE workspace_id=$1 AND actor_id=$2 AND key=$3',[w,a,d.id(req.params.key)])).rows[0];if(!r)d.fail(404,'NOT_FOUND','Operation not observed.');return {state:r.status<300?'COMMITTED':'REJECTED',status:r.status,body:r.body};});
 route('POST','/resources','ADMIN',async(db,w,a,req)=>({status:201,body:await d.mutateResource(db,w,a,req)}));
 route('PATCH','/resources/:id','ADMIN',(db,w,a,req)=>d.mutateResource(db,w,a,req,req.params.id));
 route('GET','/sync','READ',async(db,w)=>({mappings:await d.mappings(db,w)}));
 route('GET','/calendar-connections','ADMIN',async(db,w)=>({connections:(await db.query('SELECT id FROM calendar_connection WHERE workspace_id=$1 ORDER BY id',[w])).rows}));
 route('PUT','/resources/:id/calendar','ADMIN',(db,w,a,req)=>d.mapCalendar(db,w,a,req,req.params.id,false));
 route('DELETE','/resources/:id/calendar','ADMIN',(db,w,a,req)=>d.mapCalendar(db,w,a,req,req.params.id,true));
 route('POST','/sync/:id/retry','ADMIN',async(db,w,a,req)=>{const r=await db.query("UPDATE calendar_mapping SET next_attempt_at=now(),state=CASE WHEN state='AUTH_REQUIRED' THEN 'RESYNC_REQUIRED' ELSE state END WHERE workspace_id=$1 AND id=$2",[w,d.id(req.params.id)]);if(!r.rowCount)d.fail(404,'NOT_FOUND','Mapping not found.');await d.nextRevision(db,w);return {status:202,body:{state:'QUEUED',runRequested:true}};});
 app.get('/health/live',async()=>({status:'ok'}));app.get('/health/ready',async()=>{await pool.query('SELECT 1');return {status:'ok'};});
 app.get('/*',async(req,reply)=>{if(req.url.startsWith('/api/')||req.url.startsWith('/health/'))return reply.code(404).send();const root=resolve('dist-web'),path=req.url.split('?')[0];const file=path.startsWith('/assets/')?resolve(root,'.'+path):resolve(root,'index.html');if(!file.startsWith(root+'/'))return reply.code(404).send();try{const mime={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'}[extname(file)]??'application/octet-stream';return reply.type(mime).send(await readFile(file));}catch{return reply.code(404).send();}});
 return app;
}
if(process.argv[1]&&new URL('file://'+resolve(process.argv[1])).href===import.meta.url){const server=await createServer();await server.listen({host:process.env.HOST??'127.0.0.1',port:Number(process.env.PORT??4173)});for(const sig of ['SIGINT','SIGTERM'])process.on(sig,async()=>{await server.close();await pool.end();});}
