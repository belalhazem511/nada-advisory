import {read} from '../../../../../lib/store';
import {contentTypeFor,readMedia} from '../../../../../lib/media.mjs';
export const runtime='nodejs';
// Kept for images uploaded before the move to Cloudinary: new photos are linked
// straight to the CDN and never reach this route.
export async function GET(_req:Request,{params}:{params:Promise<{name:string}>}){const {name}=await params;if(!/^[a-f0-9-]{36}\.(jpeg|png|webp)$/.test(name))return new Response(null,{status:404});const s=await read();const refs=[...Object.values(s.visualImages??{}),...Object.values(s.galleryPhotos??{}).flat(),...Object.values(s.media??{})];const ref=refs.find(value=>value==='/api/visual-media/'+name||(value.startsWith('http')&&(value.split('?')[0].split('/').pop()??'')===name));if(!ref)return new Response(null,{status:404});if(ref.startsWith('http'))return Response.redirect(ref,307);try{const bytes=await readMedia(name);if(!bytes)return new Response(null,{status:404});return new Response(new Uint8Array(bytes),{headers:{'Content-Type':contentTypeFor(name),'Content-Length':String(bytes.length),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})}catch{return new Response(null,{status:404})}}
