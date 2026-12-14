// Real route and driver control flow, with isolated request, SMTP and SQL adapters.
const {test, beforeEach, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'nada-b6-'));
Object.assign(process.env,{NODE_ENV:'test',STORE_DRIVER:'sqlserver',NADA_DATA_DIR:dir,
 ADMIN_PASSWORD:'synthetic-password', ADMIN_SESSION_SECRET:'synthetic-session-secret-at-least-32-bytes'});
delete process.env.NEXT_PUBLIC_SITE_URL;
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
}).outputText,f);

function barrier(){
 let open;
 const wait = new Promise(resolve=>{open=resolve});
 return {open,wait};
}
const gates = require('../lib/operation-gate.mjs');
const dbLock = new gates.BoundedOperationGate(1,10);
const marker='global/site:perspectives-merged-v1';
const picture='home/home-2/image', gallery='home/home-2/gallery-photos';
const media=id=>'https://res.cloudinary.com/test/image/upload/v1/nada-advisory/'+id+'.webp';
const oldId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const rowId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
let db,cookie,mode,lockedState,afterUpload,discarded,uploads,events,notify,poolWait,lockWait,failPrune;
class Transaction{
 async begin(){events.push('begin')}
 async commit(){
   events.push('commit');
   if(mode!=='lost-before')db=this.draft;
   this.release();
   if(mode) throw Error('commit acknowledgement lost');
 }
 async rollback(){events.push('rollback');this.release?.()}
}
class Request{
 constructor(target){this.target=target;this.inputs={}}
 input(key,_type,value){this.inputs[key]=value;return this}
 async query(q){
 const tx=this.target;
 if(q.includes('sp_getapplock')){
   assert.ok(tx instanceof Transaction);
   events.push('acquire');
   if(dbLock.active) lockWait?.open();
   tx.release=await dbLock.acquire();
   tx.draft=structuredClone(db);
   events.push('locked');return {};
 }
 if(q.includes('AuthState')){
   if(tx===pool)return {recordset:[{SessionVersion:db.version}]};
   assert.ok(tx.release,'application lock must precede auth access');
   const state=tx.draft;
   if(q.includes('UPDATE dbo.AuthState')){events.push('revoke');state.version=String(BigInt(state.version)+1n)}
   else {events.push('auth'); if(lockedState==='error')throw Error('unavailable');}
   return {recordset:lockedState==='missing'?[]:[{SessionVersion:lockedState??state.version}]};
 }
 if(q.includes('SELECT m.Id, m.FileName')){if(failPrune)throw Error('prune failed');return {recordset:[]}}
 const s=tx===pool?db:tx.draft;
 if(q.includes('SELECT Id, Kind, Name')){
   events.push('load');
   return {recordsets:[s.entries,[],[{Key:marker,Value:'1'}],s.images,s.gallery,[],[],s.layouts,s.art]};
 }
 if(q.includes('SELECT FileName FROM'))return {recordset:Object.keys(s.urls).map(id=>({FileName:id+'.webp'}))};
 if(q.includes('INSERT INTO dbo.MediaFile')){
   s.urls[this.inputs.m0Id]=this.inputs.m0Url;return {};
 }
 // Interpret only the parameterized operations exercised by these fixtures.
 for(const line of q.split('\n')){
 const [a,b,c,d]=[...line.matchAll(/@(p\d+)/g)].map(m=>this.inputs[m[1]]);
 const keys=Object.values(this.inputs);
 if(line.startsWith('DELETE FROM dbo.VisualImage'))s.images=s.images.filter(r=>!keys.includes(r.Key));
 else if(line.startsWith('INSERT INTO dbo.VisualImage'))s.images.push({Key:a,Url:s.urls[b]});
 else if(line.startsWith('DELETE FROM dbo.PageLayoutBlock'))s.layouts=s.layouts.filter(r=>!keys.includes(r.Page));
 else if(line.startsWith('INSERT INTO dbo.PageLayoutBlock'))s.layouts.push({Page:a,BlockId:b,Type:c,Hidden:d});
 else if(line.startsWith('DELETE FROM dbo.ArtworkMedia'))s.art=[];
 else if(line.startsWith('INSERT INTO dbo.ArtworkMedia'))s.art.push({SlotId:a,Url:s.urls[b]});
 else if(line.startsWith('DELETE FROM dbo.GalleryPhoto'))s.gallery=[];
 else if(line.startsWith('INSERT INTO dbo.Entries'))s.entries[0].Delivery=Object.values(this.inputs).at(-2);
 else if(!/^(DELETE FROM dbo.(Entries|VisualText|ContentText|RemovedPhoto|RestoredPage)|INSERT INTO dbo.(VisualText|ContentText|RemovedPhoto|RestoredPage))/.test(line))throw Error('unexpected fixture SQL '+line);
 }
 return {};
 }
}
const pool={request:()=>new Request(pool)};
const fakeSql={Transaction,Request,NVarChar:String,VarChar:String,VarBinary:String,DateTime2:String};
const original=Module._load;
let gateName='instance-a';
Module._load=function(id,...rest){
 if(id==='mssql')return fakeSql;
 if(id==='./db/pool')return {schemaName:()=>'dbo',getPool:async()=>{if(poolWait){poolWait.enter.open();await poolWait.resume.wait}return pool}};
 if(id==='./operation-gate.mjs' && rest[0].filename.endsWith('store-sql.ts'))return {...gates,getProcessOperationGate:(_,a,b)=>gates.getProcessOperationGate(gateName,a,b)};
 if(id==='next/headers')return {cookies:async()=>({get:()=>({value:cookie})})};
 if(id.endsWith('/lib/media-files'))return {saveImage:async(name)=>{const url=media(name.split('.')[0]);uploads.push(url);await afterUpload?.();return url},discardImage:async url=>discarded.push(url)};
 if(id.endsWith('/lib/image-validation'))return {...original.call(this,id,...rest),validateImageDataUrl:async()=>({extension:'webp',bytes:Buffer.from('mock')})};
 if(id==='./cloudinary.mjs')return {remoteImageSize:async()=>1};
 return original.call(this,id,...rest);
};
const store=require('../lib/store.ts');
const sql=require('../lib/store-sql.ts');
const json=require('../lib/store-json.ts');
gateName='instance-b';
delete require.cache[require.resolve('../lib/store-sql.ts')];
const peer=require('../lib/store-sql.ts');
const admin=require('../src/app/api/admin/route.ts');
const visual=require('../src/app/api/visual/route.ts');
const {NextResponse}=require('next/server');
Module._load=original;
const request=(body,signal)=>new globalThis.Request('http://localhost:3000/api/test',{method:'POST',headers:{origin:'http://localhost:3000',host:'localhost:3000'},body:JSON.stringify(body),signal});
const post=(route,body,signal)=>route.POST(request(body,signal));
const send=(action,fields)=>post(visual,{action,...fields});
const current=()=>store.createSessionToken(db.version);
const readImage=()=>db.images.find(r=>r.Key===picture)?.Url;
const cases=[
 ['admin',admin,{action:'media',id:'1',data:'mock'},()=>db.art[0]?.Url],
 ['visual',visual,{action:'image',key:picture,data:'mock'},readImage]
];
beforeEach(()=>{
 db={version:'7',entries:[],urls:{[oldId]:media(oldId),[other]:media(other)},art:[{SlotId:'1',Url:media(oldId)}],
 images:[{Key:picture,Url:media(oldId)},{Key:'about/other/image',Url:media(other)}],gallery:[],
 layouts:[{Page:'home',BlockId:'home-2',Type:'home-2',Hidden:false}]};
 cookie=current();discarded=[];uploads=[];events=[];mode=lockedState=afterUpload=poolWait=lockWait=failPrune=undefined;
 notify=async()=>{throw Error('unexpected send')};require('../lib/store-common.ts').notify=(...args)=>notify(...args);
});
after(()=>fs.rmSync(dir,{force:true,recursive:true}));

for(const [label,body] of [
 ['T01 reset',{action:'reset-image',key:picture}],
 ['T02 restore',{action:'restore-page',page:'home'}],
 ['T03 gallery remove',{action:'remove-gallery-photo',key:gallery,src:'/api/art/1'}]
])test(label,async()=>{
 if(body.src)db.images[0].Key='home/home-2/photo/'+body.src;
 assert.equal((await post(visual,body)).status,200);
 assert.deepEqual(db.images,[{Key:'about/other/image',Url:media(other)}]);
 assert.equal(db.art[0].Url,media(oldId));
});

test('T08 empty layout persists privately until explicit restore',async()=>{
 assert.equal((await send('layout',{page:'home',blocks:[]})).status,200);
 const saved=await store.read();
 assert.deepEqual(saved.layouts.home,[]);
 assert.equal(saved.visualImages[picture],media(oldId));
 assert.equal(store.publicVisualData(saved).visualImages[picture],undefined);
 assert.equal((await send('restore-page',{page:'home'})).status,200);
 assert.equal((await store.read()).layouts.home,undefined);
});
for(const [label,route,body,ref] of cases){
 test(label+' T06 response failure after commit keeps upload',async()=>{
   const originalJson=NextResponse.json;let fail=true;
   NextResponse.json=function(...args){if(fail){fail=false;throw Error('response construction')}return originalJson.apply(this,args)};
   try{assert.ok((await post(route,body)).status>=400)}finally{NextResponse.json=originalJson}
   assert.equal(ref(),uploads[0]);assert.deepEqual(discarded,[]);
 });
 for(const outcome of ['lost-before','lost-after'])test(label+' T20/T21 '+outcome,async()=>{
   mode=outcome;
   assert.equal((await post(route,body)).status,503);
   assert.equal(uploads.length,1);
   assert.equal(ref(),outcome==='lost-before'?media(oldId):uploads[0]);
   assert.deepEqual(discarded,[]);
 });
 test(label+' T18/T19 replay and forged request version',async()=>{
   const token=cookie;
   assert.equal((await post(admin,{action:'logout'})).status,200);
   cookie=token;
   assert.ok([401,403].includes((await post(route,{...body,sessionVersion:db.version})).status));
   assert.deepEqual(uploads,[]);
   cookie=current();
   const r=await post(route,{...body,sessionVersion:'2',expectedSessionVersion:'2'});
   assert.equal(r.status,200);
   assert.equal(ref(),uploads[0]);
 });
 test(label+' T11/T22/T23 protected rejection after both route checks',async()=>{
   lockedState='8';
   assert.equal((await post(route,body)).status,401);
   assert.deepEqual(events,['begin','acquire','locked','auth','rollback']);
   assert.equal(ref(),media(oldId));assert.equal(uploads.length,1);assert.deepEqual(discarded,uploads);
 });
 test(label+' T25 cleanup failure preserves committed media',async()=>{
   failPrune=true;
   assert.equal((await post(route,body)).status,200);
   assert.equal(ref(),uploads[0]);assert.deepEqual(discarded,[]);
 });
}

test('T09 JSON protected writer first, logout second',async()=>{
 const v=await json.getSessionVersion();
 const start=barrier(),hold=barrier();
 const write=json.change(async s=>{start.open();await hold.wait;s.copy.first='saved'},undefined,v);
 await start.wait;const logout=json.revokeSessions();hold.open();
 await Promise.all([write,logout]);
 assert.equal((await json.read()).copy.first,'saved');
 await assert.rejects(json.change(()=>assert.fail(),undefined,v),store.SessionAuthorizationError);
});
test('T10 independent gates serialize write before logout and logout before write',async()=>{
 const start=barrier(),hold=barrier();
 const write=sql.change(async()=>{start.open();await hold.wait},undefined,'7');
 await start.wait;lockWait=barrier();const logout=peer.revokeSessions();
 await lockWait.wait;hold.open();await Promise.all([write,logout]);
 assert.ok(events.indexOf('commit')<events.indexOf('revoke'));
 const release=await dbLock.acquire();
 lockWait=barrier();const revoke=peer.revokeSessions();
 await lockWait.wait;lockWait=barrier();
 const stale=sql.change(()=>assert.fail('stale mutation'),undefined,'8');
 await lockWait.wait;release();await revoke;await assert.rejects(stale,store.SessionAuthorizationError);
 assert.equal(db.version,'9');
});
for(const state of ['missing','bad-version','error'])test('T12 transactional auth '+state,async()=>{
 lockedState=state;
 await assert.rejects(store.changeAuthorized(()=>assert.fail()),store.AuthStateUnavailableError);
 assert.equal(events.includes('load'),false);
});
test('T13/T15 queued SQL abort and active SQL completion',async()=>{
 const start=barrier(),hold=barrier(),a=new AbortController(),b=new AbortController();
 const active=sql.change(async()=>{start.open();await hold.wait},a.signal,'7');
 await start.wait;
 const queued=sql.change(()=>assert.fail(),b.signal,'7');
 b.abort();a.abort();
 try{await assert.rejects(queued,gates.OperationCancelledError)}finally{hold.open();await active}
 assert.deepEqual(events,['begin','acquire','locked','auth','load','commit']);
});
test('T14 abort during pool acquisition prevents begin',async()=>{
 const c=new AbortController();
 poolWait={enter:barrier(),resume:barrier()};
 const writing=sql.change(()=>{},c.signal,'7');
 await poolWait.enter.wait;c.abort();poolWait.resume.open();
 await assert.rejects(writing,gates.OperationCancelledError);
 assert.deepEqual(events,[]);
});
test('T16 version boundaries',async()=>{
 const max='9223372036854775807';
 assert.equal(store.verifiedSessionVersion(store.createSessionToken(max)),max);
 assert.throws(()=>store.createSessionToken('9223372036854775808'));
 await json.change(s=>{s.authState.sessionVersion=max});
 await assert.rejects(json.revokeSessions(),/exhausted/);
 assert.equal(await json.getSessionVersion(),max);
 db.version=max;await assert.rejects(sql.revokeSessions());assert.equal(db.version,max);
});
async function delayedAdmin(body){
 const req=request(body);const stream=req.body;
 const start=barrier(),resume=barrier();
 Object.defineProperty(req,'body',{get(){return {getReader(){
 const reader=stream.getReader(),read=reader.read.bind(reader);
 reader.read=async()=>{start.open();await resume.wait;return read()};return reader;
 }}}});
 const response=admin.POST(req);await start.wait;await peer.revokeSessions();
 const fresh=current();resume.open();return {response:await response,fresh};
}
test('T17 stale logout cannot invalidate an intervening new login',async()=>{
 const {response,fresh}=await delayedAdmin({action:'logout'});
 assert.equal(response.status,401);cookie=fresh;assert.equal(await store.authorized(),true);
});
function seedRetry(){
 db.entries=[{Id:rowId,Kind:'contact',Name:'Test',Email:'synthetic@example.invalid',Message:'test',Status:'New',Delivery:'Failed',CreatedAt:new Date()}];
}
test('D6 T24 revoked before retry cannot send',async()=>{
 seedRetry();let sends=0;notify=async()=>{sends++;return 'Sent'};
 const {response}=await delayedAdmin({action:'retry',id:rowId});
 assert.equal(response.status,401);assert.equal(sends,0);
});
test('T24 concurrent retries deliver once, logout waits for delivery',async()=>{
 seedRetry();let sends=0;
 const start=barrier(),hold=barrier();notify=async()=>{sends++;start.open();await hold.wait;return 'Sent'};
 const retry=()=>post(admin,{action:'retry',id:rowId});
 const first=retry();await start.wait;
 const second=retry();const logout=peer.revokeSessions();
 hold.open();await Promise.all([first,second,logout]);
 assert.equal(sends,1);assert.equal(db.entries[0].Delivery,'Sent');
 assert.ok(events.indexOf('commit')<events.indexOf('revoke'));
 cookie=current();await retry();assert.equal(sends,1);
});
test('D7 example local origin allows localhost and rejects foreign origins',()=>{
 const example=fs.readFileSync(path.join(__dirname,'../.env.example'),'utf8');
 process.env.NEXT_PUBLIC_SITE_URL=example.match(/^NEXT_PUBLIC_SITE_URL=(.*)$/m)[1].trim();
 try{
 assert.equal(store.sameOrigin(request({})),true);
 const req=request({});req.headers.set('origin','https://foreign.invalid');assert.equal(store.sameOrigin(req),false);
 }finally{delete process.env.NEXT_PUBLIC_SITE_URL}
});
