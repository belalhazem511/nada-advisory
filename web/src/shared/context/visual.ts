// Visual-editor state. Reached only from client components, which is where it
// lived before the split (the old components/content.tsx), so no new directive
// is needed here; the client boundary moves with copy.tsx/editable-image.tsx.
import {createContext,useContext} from 'react';
import type {VisualData} from '../types/visual';

export const empty:VisualData={copy:{},visualCopy:{},visualImages:{},layouts:{},galleryPhotos:{},removedPhotos:{},restoredPages:{},media:{}};
export const Context=createContext({data:empty,admin:false,editing:false,setEditing:(_v:boolean)=>{},save:async(_b:Record<string,unknown>)=>{}});
export const Scope=createContext('global');
export const useVisual=()=>useContext(Context);
