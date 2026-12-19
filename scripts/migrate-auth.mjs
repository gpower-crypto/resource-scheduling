import {getMigrations} from 'better-auth/db/migration';
import {auth,pool} from '../apps/api/src/auth/config.mjs';
const guard=await pool.connect();
try{await guard.query('SELECT pg_advisory_lock(721513010)');const m=await getMigrations(auth.options);await m.runMigrations();console.log('Auth schema migration verified');}finally{await guard.query('SELECT pg_advisory_unlock(721513010)').catch(()=>{});guard.release();await pool.end();}
