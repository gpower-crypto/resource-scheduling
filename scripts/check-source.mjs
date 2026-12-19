// Basic dependency-free source hygiene; TypeScript typecheck is a separate gate.
import {readdir,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
let count=0;
async function walk(dir){for(const e of await readdir(dir,{withFileTypes:true})){const file=path.join(dir,e.name);if(e.isDirectory())await walk(file);else if(/\.(mjs|ts|tsx)$/.test(file)){const text=await readFile(file,'utf8');if(/^(<<<<<<<|=======|>>>>>>>)\s/m.test(text))throw Error('Merge marker: '+file);if(/^\s*debugger\s*;?\s*$/m.test(text))throw Error('Debugger statement: '+file);if(file.endsWith('.mjs')){const result=spawnSync(process.execPath,['--check',file],{stdio:'inherit'});if(result.status!==0)throw Error('Syntax check: '+file);}count++;}}}
for(const dir of ['apps','packages','scripts','tests'])await walk(dir);console.log('Source hygiene checked '+count+' files');
