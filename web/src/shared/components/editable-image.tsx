'use client';
import {useContext,type ComponentProps} from 'react';
import {Scope,useVisual} from '../context/visual';
function originalSource(src:string){const m=src.match(/^\/api\/art\/(\d+)$/);return m?`/art/art-${m[1].padStart(2,'0')}.webp`:src}
function displaySource(src:string,media?:Record<string,string>){const m=src.match(/^\/api\/art\/(\d+)$/);return m&&!media?.[m[1]]?`/art/art-${m[1].padStart(2,'0')}.webp`:src}
const widths=[640,828,1080,1200,1920];
const brandWidths=[256,384,640,1080];
const responsive=(src:string)=>src.startsWith('/art/')||src.startsWith('/brand/')||src.startsWith('/api/art/')||src.startsWith('/api/visual-media/');
const optimized=(src:string,w:number)=>`/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=75`;
function srcSetFor(src:string){if(!responsive(src))return undefined;const list=src.startsWith('/brand/')?brandWidths:widths;return list.map(w=>`${optimized(src,w)} ${w}w`).join(', ')}
function useImage(field:string,src:string){const {data,editing}=useVisual();const scope=useContext(Scope);const page=scope.split('/')[0];const key=scope+'/'+field+'/'+src;const base=data.restoredPages[page]?originalSource(src):displaySource(src,data.media);return {key,editing,value:data.visualImages[key]??base}}
export function EditableImage({field,src,sizes,srcSet,decoding,...props}:ComponentProps<'img'>&{field:string}){const {key,editing,value}=useImage(field,String(src));const set=srcSet??srcSetFor(value);return <img {...props} src={value} srcSet={set} sizes={set?sizes??'(max-width: 600px) 100vw, (max-width: 1000px) 50vw, 33vw':undefined} decoding={decoding??'async'} data-ve-image={editing?key:undefined} data-ve-source={editing?value:undefined}/>}
export function EditableBackground({field,src,className}:{field:string;src:string;className:string}){const {key,editing,value}=useImage(field,src);const set=srcSetFor(value);return <img className={className} src={value} srcSet={set} sizes={set?'100vw':undefined} alt="" fetchPriority="high" decoding="async" data-ve-image={editing?key:undefined} data-ve-source={editing?value:undefined}/>}
