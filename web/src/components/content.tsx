'use client';
import {createContext,useContext,useState,type ReactNode,type ComponentProps} from 'react';
export type Block={id:string;type:string;hidden:boolean};
export type VisualData={copy:Record<string,string>;visualCopy:Record<string,string>;visualImages:Record<string,string>;layouts:Record<string,Block[]>;galleryPhotos:Record<string,string[]>;removedPhotos:Record<string,string[]>;restoredPages:Record<string,boolean>;media?:Record<string,string>};
const empty:VisualData={copy:{},visualCopy:{},visualImages:{},layouts:{},galleryPhotos:{},removedPhotos:{},restoredPages:{},media:{}};
const Context=createContext({data:empty,admin:false,editing:false,setEditing:(_v:boolean)=>{},save:async(_b:Record<string,unknown>)=>{}});
export const Scope=createContext('global');
export const useVisual=()=>useContext(Context);
export function ContentProvider({children,initial=empty,admin=false}:{children:ReactNode;initial?:VisualData;admin?:boolean}){const [data,setData]=useState(initial);const [editing,setEditing]=useState(false);async function save(body:Record<string,unknown>){const r=await fetch('/api/visual',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw Error(j.error||'Save failed');setData(j)}return <Context.Provider value={{data,admin,editing,setEditing,save}}>{children}</Context.Provider>}
export function Copy({id,children}:{id:string;children:string}){const {data,editing}=useVisual();const scope=useContext(Scope);const key=scope+'/'+id;const value=data.visualCopy[key]??(data.restoredPages[scope.split('/')[0]]?undefined:data.copy[id])??children;const important=!id.startsWith("nav.")&&!id.endsWith(".label")&&(children.trim().length>3||id==="app.page.extra.2")&&children!==children.toUpperCase()&&!/[↗↓×]/.test(children)&&!/^Menu|^Home$|^Discover $/.test(children);return editing&&important?<span data-ve-text={key}>{value}</span>:<>{value}</>}
function originalSource(src:string){const m=src.match(/^\/api\/art\/(\d+)$/);return m?`/art/art-${m[1].padStart(2,'0')}.webp`:src}
function displaySource(src:string,media?:Record<string,string>){const m=src.match(/^\/api\/art\/(\d+)$/);return m&&!media?.[m[1]]?`/art/art-${m[1].padStart(2,'0')}.webp`:src}
const widths=[640,828,1080,1200,1920];
const responsive=(src:string)=>src.startsWith('/art/')||src.startsWith('/api/art/')||src.startsWith('/api/visual-media/');
const optimized=(src:string,w:number)=>`/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=75`;
function srcSetFor(src:string){return responsive(src)?widths.map(w=>`${optimized(src,w)} ${w}w`).join(', '):undefined}
function useImage(field:string,src:string){const {data,editing}=useVisual();const scope=useContext(Scope);const page=scope.split('/')[0];const key=scope+'/'+field+'/'+src;const base=data.restoredPages[page]?originalSource(src):displaySource(src,data.media);return {key,editing,value:data.visualImages[key]??base}}
export function EditableImage({field,src,sizes,srcSet,decoding,...props}:ComponentProps<'img'>&{field:string}){const {key,editing,value}=useImage(field,String(src));const set=srcSet??srcSetFor(value);return <img {...props} src={value} srcSet={set} sizes={set?sizes??'(max-width: 600px) 100vw, (max-width: 1000px) 50vw, 33vw':undefined} decoding={decoding??'async'} data-ve-image={editing?key:undefined} data-ve-source={editing?value:undefined}/>}
export function EditableBackground({field,src,className}:{field:string;src:string;className:string}){const {key,editing,value}=useImage(field,src);const set=srcSetFor(value);return <img className={className} src={value} srcSet={set} sizes={set?'100vw':undefined} alt="" fetchPriority="high" decoding="async" data-ve-image={editing?key:undefined} data-ve-source={editing?value:undefined}/>}
