import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHmac,timingSafeEqual} from 'node:crypto';
import {cookies} from 'next/headers';
export type EntryKind='contact'|'tour'|'review';
export type Entry={id:string;kind:EntryKind;name:string;showName?:boolean;email:string;message:string;date:string;time:string;topic:string;status:string;created:string;delivery:string};
export type Block={id:string;type:string;hidden:boolean};
export type Store={entries:Entry[];copy:Record<string,string>;media:Record<string,string>;galleryPhotos?:Record<string,string[]>;removedPhotos?:Record<string,string[]>;restoredPages?:Record<string,boolean>;visualCopy?:Record<string,string>;visualImages?:Record<string,string>;layouts?:Record<string,Block[]>};
const root=process.env.NADA_DATA_DIR ? path.resolve(process.env.NADA_DATA_DIR) : path.join(process.cwd(),'.nada-data');
const file=path.join(root,'store.json');
const empty=():Store=>({entries:[],copy:{},media:{}});
export async function read():Promise<Store>{try{const data=JSON.parse(await fs.readFile(file,'utf8')) as Partial<Store>;return {...empty(),...data,entries:Array.isArray(data.entries)?data.entries:[],copy:data.copy&&typeof data.copy==='object'?data.copy:{},media:data.media&&typeof data.media==='object'?data.media:{}}}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;return empty()}}
let queue:Promise<unknown>=Promise.resolve();
export function change<T>(fn:(s:Store)=>T|Promise<T>):Promise<T>{const task=queue.then(async()=>{const s=await read();const result=await fn(s);await fs.mkdir(root,{recursive:true,mode:0o700});const tmp=file+'.'+randomUUID();await fs.writeFile(tmp,JSON.stringify(s,null,2),{mode:0o600});await fs.rename(tmp,file);try{await fs.chmod(file,0o600)}catch{}return result});queue=task.catch(()=>{});return task}
export function equal(a:string,b:string){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}
const sign=(s:string)=>createHmac('sha256',process.env.ADMIN_SESSION_SECRET||'').update(s).digest('hex');
export function configured(){return !!process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length>=12 && (process.env.ADMIN_SESSION_SECRET||'').length>=32}
export function session(){const body=String(Date.now()+8*3600000)+'.'+randomUUID();return body+'.'+sign(body)}
export async function authorized(){if(!configured())return false;const value=(await cookies()).get('nada_admin')?.value||'';const [expiry,nonce,mac]=value.split('.');if(!expiry||!nonce||!mac)return false;const exp=Number(expiry);if(!Number.isFinite(exp)||exp<=Date.now())return false;return equal(mac,sign(expiry+'.'+nonce))}
export function sameOrigin(req:Request){const origin=req.headers.get('origin');const host=req.headers.get('x-forwarded-host')?.split(',')[0]?.trim()||req.headers.get('host');if(origin){try{return !!host && new URL(origin).host===host}catch{return false}}const secFetch=req.headers.get('sec-fetch-site');if(secFetch) return secFetch==='same-origin';return false}
export async function notify(e:Entry){if(!process.env.RESEND_API_KEY||!process.env.NOTIFY_TO||!process.env.NOTIFY_FROM)return 'Not configured';try{const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.NOTIFY_FROM,to:[process.env.NOTIFY_TO],reply_to:e.email||undefined,subject:`Nada Advisory: ${e.kind} request`,text:[`Kind: ${e.kind}`,`Name: ${e.name}`,`Email: ${e.email}`,e.topic?`Topic: ${e.topic}`:'',e.date?`Date: ${e.date}`:'',e.time?`Time: ${e.time}`:'','',e.message].filter(Boolean).join('\n') }),signal:AbortSignal.timeout(10000)});return res.ok?'Sent':'Failed'}catch{return 'Failed'}}
export const dataRoot=root;
