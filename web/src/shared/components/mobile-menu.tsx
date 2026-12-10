'use client';
import {NavigationLinks} from './navigation-links';
import {useEffect,useRef,useState} from 'react';
import {Copy} from './copy';

export default function MobileMenu(){
 const [open,setOpen]=useState(false);
 const root=useRef<HTMLDivElement>(null);
 const trigger=useRef<HTMLButtonElement>(null);
 const closeMenu=(restoreFocus=false)=>{
  const nav=root.current?.querySelector('nav');
  if(restoreFocus|| (nav&&nav.contains(document.activeElement))) trigger.current?.focus();
  setOpen(false);
 };
 useEffect(()=>{
  if(!open)return;
  const onKey=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){
    event.preventDefault();
    closeMenu(true);
   }
  };
  const onPointer=(event:PointerEvent)=>{
   if(event.target instanceof Element&&event.target.closest('.ve-order-control,.ve-pencil,.ve-modal,.ve-toolbar'))return;
   if(root.current&&!root.current.contains(event.target as Node)) closeMenu(false);
  };
  document.addEventListener('keydown',onKey);
  document.addEventListener('pointerdown',onPointer);
  return()=>{document.removeEventListener('keydown',onKey);document.removeEventListener('pointerdown',onPointer)};
 },[open]);
 return <div ref={root} className={`mobile-menu ${open?'is-open':''}`}>
  <button ref={trigger} type="button" className="mobile-menu-trigger" aria-expanded={open} aria-controls="mobile-navigation" onClick={()=>open?closeMenu(true):setOpen(true)}>
   <span className="mobile-menu-icon" aria-hidden="true"><i/><i/></span>
   <Copy id={open?"components.site.close-menu":"components.site.extra.2"}>{open?'Close':'Menu'}</Copy>
  </button>
  <nav id="mobile-navigation" className="mobile-menu-panel" aria-label="Mobile navigation" aria-hidden={!open} inert={!open}>
   <NavigationLinks mobile onNavigate={()=>closeMenu(true)}/>
  </nav>
 </div>;
}
