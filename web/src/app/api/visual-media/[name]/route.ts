import {dataRoot,read} from '../../../../../lib/store';
import fs from 'node:fs/promises';
import path from 'node:path';
export async function GET(_req:Request,{params}:{params:Promise<{name:string}>}){const {name}=await params;if(!/^[a-f0-9-]{36}\.(jpeg|png|webp)$/.test(name))return new Response(null,{status:404});const s=await read();if(![...Object.values(s.visualImages??{}),...Object.values(s.galleryPhotos??{}).flat()].includes('/api/visual-media/'+name))return new Response(null,{status:404});try{return new Response(new Uint8Array(await fs.readFile(path.join(dataRoot,'media',name))),{headers:{'Content-Type':'image/'+name.split('.').pop(),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})}catch{return new Response(null,{status:404})}}
