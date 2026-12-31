'use client';
import {useContext} from 'react';
import {Scope,useVisual} from '../context/visual';
export function Copy({id,children}:{id:string;children:string}){const {data,editing}=useVisual();const scope=useContext(Scope);const key=scope+'/'+id;const value=data.visualCopy[key]??(data.restoredPages[scope.split('/')[0]]?undefined:data.copy[id])??children;return editing&&children.trim()&&!/^[\s↗↘↓↑←→×+−·]+$/.test(children)?<span data-ve-text={key} data-ve-value={value} tabIndex={0} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();e.currentTarget.click()}}}>{value||<span className="ve-empty-copy" aria-label="Empty text">＋</span>}</span>:<>{value}</>}
