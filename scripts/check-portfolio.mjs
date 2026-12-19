// Read-only evidence and publication review; never print matched secret values.
import {spawnSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
const git=(...args)=>{const r=spawnSync('git',args,{maxBuffer:32*1024*1024});if(r.status!==0)throw Error('git '+args[0]+' failed');return r.stdout;};
const manifest=JSON.parse(readFileSync('docs/screenshots/manifest.json','utf8'));
for(const entry of manifest.files){const bytes=readFileSync(path.join('docs/screenshots',entry.file));if(bytes.length!==entry.bytes||createHash('sha256').update(bytes).digest('hex')!==entry.sha256||bytes[0]!==255||bytes[1]!==216)throw Error('Screenshot integrity failed: '+entry.file);}
const docs=['README.md','docs/walkthrough.md','docs/engineering.md','docs/interview-preparation.md','docs/local-development.md','docs/public-release-review.md'];
for(const file of docs){const body=readFileSync(file,'utf8');for(const m of body.matchAll(/\]\(([^\s)]+)\)|<img\s+src="([^"]+)"/g)){const url=m[1]??m[2];if(/^(?:https?:|#|mailto:)/.test(url))continue;const target=url.split('#')[0];if(target&&!existsSync(path.resolve(path.dirname(file),decodeURIComponent(target))))throw Error('Broken relative link: '+file+' -> '+target);}}
console.log('Portfolio integrity: '+manifest.files.length+' JPEG hashes and '+docs.length+' documentation link sets verified');
const rules=[
 ['private-key',/-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/g],
 ['github-token',/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/g],
 ['provider-key',/\b(?:AIza[0-9A-Za-z_-]{35}|AKIA[A-Z0-9]{16}|ya29\.[0-9A-Za-z_-]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{25,})\b/g],
 ['credential-url',/\b(?:postgres(?:ql)?|https?):\/\/[^/\s:'"]+:[^@\s'"]+@/gi],
 ['private-research-locator',/https:\/\/chatgpt\.com\/library\?file_id=libfile_[a-z0-9]{20,}|\blibfile_[a-f0-9]{24,}\b/gi],
 ['credential-assignment',/^\s*(?:AUTH_SECRET|SEED_PASSWORD|POSTGRES_PASSWORD|CALENDAR_CLIENT_SECRET|CALENDAR_TOKEN_ENCRYPTION_KEY)\s*[:=]\s*['"]?[A-Za-z0-9_!@#-]{8,}/gm]
];
function scan(buffer,file){if(buffer.includes(0))return [];const text=buffer.toString('utf8'),hits=[];for(const [kind,re] of rules){for(const m of text.matchAll(re)){const line=text.slice(0,m.index).split('\n').length;const demo=/disposable|fixture|example|test-only/i.test(m[0])||m[0].includes('<your-')||m[0].includes('${');hits.push({kind:demo?'synthetic-'+kind:kind,line});}}return hits;}
const tracked=git('ls-files','-z').toString().split('\0').filter(Boolean);
const suspiciousPaths=tracked.filter(x=>/(?:^|\/)(?:\.env(?:\..+)?|node_modules|dist-web|test-results|coverage|playwright-report)(?:\/|$)|\.(?:pem|key|p12|pfx|dump|sqlite3?)$/i.test(x)&&x!=='.env.example');
const current=[];for(const file of tracked){const hits=scan(readFileSync(file),file);if(hits.length)current.push({file,hits});}
const objects=git('rev-list','--objects','--all').toString().trim().split('\n').map(l=>{const i=l.indexOf(' ');return i<0?null:{oid:l.slice(0,i),file:l.slice(i+1)};}).filter(Boolean);
let examined=0;const historical=[];for(const o of objects){const type=git('cat-file','-t',o.oid).toString().trim();if(type!=='blob')continue;examined++;const hits=scan(git('cat-file','blob',o.oid),o.file);if(hits.length)historical.push({file:o.file,oid:o.oid.slice(0,12),hits});}
const summary=items=>{const counts={};for(const i of items)for(const h of i.hits)counts[h.kind]=(counts[h.kind]??0)+1;return counts;};
const result={trackedFiles:tracked.length,uniqueHistoricalBlobs:examined,refCount:git('for-each-ref','--format=%(refname)').toString().trim().split('\n').length,suspiciousTrackedPaths:suspiciousPaths,currentCounts:summary(current),historyCounts:summary(historical),current,historyLocations:historical.filter(o=>o.hits.some(h=>!h.kind.startsWith('synthetic-'))),scope:'Tracked checkout and all fetched Git refs; regex triage only, not a complete secret scanner. Does not cover PR/issue bodies, hosted logs, artifacts, settings or identities.'};
console.log('PUBLICATION_REVIEW '+JSON.stringify(result));
if(suspiciousPaths.length||current.some(o=>o.hits.some(h=>!h.kind.startsWith('synthetic-')&&h.kind!=='credential-url'&&h.kind!=='credential-assignment')))throw Error('Current tracked publication review requires inspection; see redacted locations');
