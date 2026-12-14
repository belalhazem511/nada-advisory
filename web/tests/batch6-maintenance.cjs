// Run the actual maintenance entry points against a private, synthetic filesystem.
// Substitute mssql locally. No credentials, live provider calls or GC deletions.
const {test,after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'nada-b6-cli-'));
const name='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp';
const source=path.join(root,'.nada-data');
fs.mkdirSync(path.join(source,'media'),{recursive:true});
fs.writeFileSync(path.join(source,'media',name),'synthetic');
fs.writeFileSync(path.join(source,'store.json'),JSON.stringify({entries:[],copy:{},media:{1:name},layouts:{home:[]},authState:{sessionVersion:'99'},authStateInitialized:true}));
fs.cpSync(path.join(__dirname,'../scripts'),path.join(root,'scripts'),{recursive:true});
fs.cpSync(path.join(__dirname,'../lib'),path.join(root,'lib'),{recursive:true});
const mock=path.join(root,'node_modules/mssql');
fs.mkdirSync(mock,{recursive:true});
fs.writeFileSync(path.join(mock,'index.js'),[
"const scenario=process.env.SCENARIO;",
"const fs=require('node:fs/promises');",
"const name=process.env.FILE_NAME;",
"global.fetch=async()=>new Response(null,{status:200});",
"if(scenario.startsWith('gc'))fs.unlink=async()=>{console.log('GC UNLINK ATTEMPT');throw Error('fixture denied')};",
"class Request{",
" constructor(){this.values={}}",
" input(key,type,value){this.values[key]=value;return this}",
" async query(q){",
" if(q.includes('sys.tables'))return {recordset:[{name:'AuthState',rows:1}, {name:'Entries',rows:scenario==='populated'?1:0}]};",
" if(q.includes('SELECT Id, FileName'))return {recordset:scenario==='gc-fail'?[]:[{FileName:name,Url:'https://legacy.invalid/api/visual-media/'+name,Root:'uploads'}]};",
" if(q.includes('AuthState'))throw Error('unexpected auth mutation');",
" if(q.includes('INSERT INTO dbo.PageLayoutBlock'))console.log('LAYOUT',JSON.stringify(this.values));",
" return {};}}",
"class Transaction{async begin(){} async commit(){if(scenario==='uncertain')throw Error('ack lost');console.log('COMMITTED')}async rollback(){if(scenario==='uncertain')throw Error('rollback failed')}}",
"module.exports={Request,Transaction,VarChar:String,NVarChar:String,VarBinary:String,connect:async()=>({request:()=>new Request(),close:async()=>{}})};"
].join('\n'));
after(()=>fs.rmSync(root,{recursive:true,force:true}));
function run(scenario,...args){
 const gc=scenario.startsWith('gc');
 const target=path.join(root,scenario);
 if(gc){
 fs.mkdirSync(path.join(target,'media'),{recursive:true});
 fs.writeFileSync(path.join(target,'media',name),'synthetic');
 }
 const result=spawnSync(process.execPath,[gc?'scripts/media-gc.mjs':'scripts/db-import.mjs',...args],{
 cwd:root,encoding:'utf8',timeout:15000,
 env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:root,TMP:root,SCENARIO:scenario,FILE_NAME:name,
 DATABASE_CONNECTION_STRING:'synthetic',NADA_DATA_DIR:'',MEDIA_ROOT:target,MEDIA_URL_BASE:'https://legacy.invalid',
 CLOUDINARY_DELIVERY_ORIGINS:'https://legacy.invalid'}
 });
 assert.ifError(result.error);
 return {status:result.status,log:result.stdout+result.stderr};
}
const dir='--dir='+source;
test('D9 blank data dir uses runtime default; explicit source also works',()=>{
 for(const args of [[],[dir]]){
 const r=run('dry','--dry-run',...args);
 assert.equal(r.status,0,r.log);assert.match(r.log,/Dry run/);
 }
});
test('T04 migrated target preserves AuthState and imports empty layout',()=>{
 const r=run('fresh',dir);
 assert.equal(r.status,0,r.log);assert.match(r.log,/COMMITTED/);
 assert.match(r.log,/LAYOUT .*"BlockId":""/);
});
test('T05 populated destination requires explicit merge consent',()=>{
 const r=run('populated',dir);
 assert.equal(r.status,1);assert.doesNotMatch(r.log,/COMMITTED/);
 const merge=run('populated',dir,'--force');assert.equal(merge.status,0,merge.log);
});
test('T07 absolute legacy URL protects registered disk file',()=>{
 const r=run('gc-legacy','--apply','--strict');
 assert.doesNotMatch(r.log,/GC UNLINK ATTEMPT/);
 assert.match(r.log,/0 orphan file/);
});
test('T26 report only by default, failed removal remains a strict issue',()=>{
 const dry=run('gc-fail');
 assert.doesNotMatch(dry.log,/GC UNLINK ATTEMPT/);assert.match(dry.log,/1 orphan file/);
 const r=run('gc-fail','--strict','--apply');
 assert.match(r.log,/GC UNLINK ATTEMPT/);assert.match(r.log,/1 orphan file/);
 assert.equal(r.status,2,r.log);
});
test('T27 lost import commit response preserves copied files and reports uncertainty',()=>{
 const r=run('uncertain',dir,'--force');
 assert.equal(r.status,1);assert.match(r.log,/commit outcome.*unknown/i);
 assert.doesNotMatch(r.log,/transaction rolled back/i);
 assert.equal(fs.readFileSync(path.join(root,'uncertain','media',name),'utf8'),'synthetic');
});
