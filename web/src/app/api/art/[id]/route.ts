import {read,dataRoot} from '../../../../../lib/store';
import fs from 'node:fs/promises';
import path from 'node:path';
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){const {id}=await params;if(!/^([1-9]|1[0-9])$/.test(id))return new Response(null,{status:404});const s=await read();const name=s.media[id];if(!name)return Response.redirect(new URL(`/art/art-${id.padStart(2,'0')}.webp`,req.url),307);try{const bytes=await fs.readFile(path.join(dataRoot,'media',path.basename(name)));return new Response(new Uint8Array(bytes),{headers:{'Content-Type':'image/'+name.split('.').pop(),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})}catch{return new Response(null,{status:404})}}
