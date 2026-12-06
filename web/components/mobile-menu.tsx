'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {Copy} from './content';

export default function MobileMenu({items}:{items:string[][]}){
 const [open,setOpen]=useState(false);
 const root=useRef<HTMLDivElement>(null);
 const trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  if(!open)return;
  const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'){setOpen(false);trigger.current?.focus()}};
  const onPointer=(event:PointerEvent)=>{if(root.current&&!root.current.contains(event.target as Node))setOpen(false)};
  document.addEventListener('keydown',onKey);
  document.addEventListener('pointerdown',onPointer);
  return()=>{document.removeEventListener('keydown',onKey);document.removeEventListener('pointerdown',onPointer)};
 },[open]);
 return <div ref={root} className={`mobile-menu ${open?'is-open':''}`}>
  <button ref={trigger} type="button" className="mobile-menu-trigger" aria-expanded={open} aria-controls="mobile-navigation" onClick={()=>setOpen(value=>!value)}>
   <span className="mobile-menu-icon" aria-hidden="true"><i/><i/></span>
   <Copy id="components.site.extra.2">{open?'Close':'Menu'}</Copy>
  </button>
  <nav id="mobile-navigation" className="mobile-menu-panel" aria-label="Mobile navigation" aria-hidden={!open} inert={!open}>
   {items.map(([name,path],index)=><Link key={path} href={path} style={{'--menu-index':index} as React.CSSProperties} onClick={()=>setOpen(false)}><Copy id={`nav.${path}`}>{name}</Copy><span aria-hidden="true">↗</span></Link>)}
  </nav>
 </div>;
}
