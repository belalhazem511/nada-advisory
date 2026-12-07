'use client';
import {useState,type ReactNode} from 'react';
import {Context,empty} from './visual';
import type {VisualData} from '../types/visual';
export function ContentProvider({children,initial=empty,admin=false}:{children:ReactNode;initial?:VisualData;admin?:boolean}){const [data,setData]=useState(initial);const [editing,setEditing]=useState(false);async function save(body:Record<string,unknown>){const r=await fetch('/api/visual',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw Error(j.error||'Save failed');setData(j)}return <Context.Provider value={{data,admin,editing,setEditing,save}}>{children}</Context.Provider>}
