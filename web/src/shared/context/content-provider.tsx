'use client';
import {useState,type ReactNode} from 'react';
import {Context,empty} from './visual';
import {saveVisual} from '@/services/visual';
import type {VisualData} from '../types/visual';
export function ContentProvider({children,initial=empty,admin=false}:{children:ReactNode;initial?:VisualData;admin?:boolean}){const [data,setData]=useState(initial);const [editing,setEditing]=useState(false);async function save(body:Record<string,unknown>){setData(await saveVisual(body))}return <Context.Provider value={{data,admin,editing,setEditing,save}}>{children}</Context.Provider>}
