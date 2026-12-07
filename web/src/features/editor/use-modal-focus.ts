import {useEffect,useRef} from 'react';

export function useModalFocus(open:boolean,onClose:()=>void,getReturnFocus?:()=>HTMLElement|null){
 const ref=useRef<HTMLDivElement>(null);
 const close=useRef(onClose);close.current=onClose;
 const restore=useRef(getReturnFocus);restore.current=getReturnFocus;
 useEffect(()=>{
  if(!open)return;
  const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
  const el=ref.current;
  const visible=(node:HTMLElement)=>node.getClientRects().length>0&&getComputedStyle(node).visibility!=='hidden'&&!node.closest('[hidden],[inert]');
  const focusables=()=>el?Array.from(el.querySelectorAll<HTMLElement>('button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')).filter(visible):[];
  const field=el?.querySelector<HTMLElement>('textarea:not([disabled]),input:not([disabled]):not([type="file"])');
  const initial=field&&visible(field)?field:focusables()[0]??el;
  initial?.focus();
  const onKey=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close.current();return}
   if(event.key!=='Tab')return;
   const list=focusables();if(!list.length)return;
   const first=list[0],last=list[list.length-1];
   if(event.shiftKey&&(document.activeElement===first||!el?.contains(document.activeElement))){event.preventDefault();last.focus()}
   else if(!event.shiftKey&&(document.activeElement===last||!el?.contains(document.activeElement))){event.preventDefault();first.focus()}
  };
  document.addEventListener('keydown',onKey,true);
  return()=>{document.removeEventListener('keydown',onKey,true);const back=restore.current?.()??previous;if(back&&document.contains(back))back.focus()};
 },[open]);
 return ref;
}
