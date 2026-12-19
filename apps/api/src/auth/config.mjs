import { betterAuth } from 'better-auth';
import pg from 'pg';
const databaseURL=process.env.DATABASE_URL, secret=process.env.AUTH_SECRET, origin=process.env.APP_ORIGIN;
if(!databaseURL||!secret||secret.length<32||!origin)throw new Error('DATABASE_URL, AUTH_SECRET (32+ characters), APP_ORIGIN required');
export const pool=new pg.Pool({connectionString:databaseURL});
export const auth=betterAuth({database:pool,secret,baseURL:origin,basePath:'/api/auth',trustedOrigins:[origin],emailAndPassword:{enabled:true,disableSignUp:true,minPasswordLength:12},rateLimit:{enabled:true,window:60,max:100,customRules:{'/sign-in/email':{window:60,max:10}}},advanced:{useSecureCookies:origin.startsWith('https:')}});
