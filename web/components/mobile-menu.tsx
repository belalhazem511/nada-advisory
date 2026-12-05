'use client';
import Link from 'next/link';
import {useRef} from 'react';
import {Copy} from './content';
export default function MobileMenu({items}:{items:string[][]}){
 const ref=useRef<HTMLDetailsElement>(null);
 const close=()=>{const el=ref.current;if(!el?.open)return;el.open=false;el.querySelector('summary')?.focus()};
 return <details ref={ref} className="mobile-menu" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();close()}}}><summary><Copy id="components.site.extra.2">{"Menu ☰"}</Copy></summary><div>{items.map(([name,path])=><Link key={path} href={path} onClick={close}><Copy id={`nav.${path}`}>{name}</Copy></Link>)}</div></details>;
}
