'use client';
import {useContext} from 'react';
import {Scope,useVisual} from '../context/visual';
export function Copy({id,children}:{id:string;children:string}){const {data,editing}=useVisual();const scope=useContext(Scope);const key=scope+'/'+id;const value=data.visualCopy[key]??(data.restoredPages[scope.split('/')[0]]?undefined:data.copy[id])??children;const important=!id.startsWith("nav.")&&!id.endsWith(".label")&&(children.trim().length>3||id==="app.page.extra.2")&&children!==children.toUpperCase()&&!/[↗↓×]/.test(children)&&!/^Menu|^Home$|^Discover $/.test(children);return editing&&important?<span data-ve-text={key}>{value}</span>:<>{value}</>}
