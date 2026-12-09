'use client';
import {EditableFlow} from '@/shared/components/editable-flow';

import {Copy} from '@/shared/components/copy';
import {EditableImage} from '@/shared/components/editable-image';
import {useState,useRef,useEffect} from 'react';
import Link from 'next/link';
import {art} from '@/shared/utils/artwork';
import {services} from '@/shared/constants/services';
import {useOrderedGallery,AddGalleryPhoto,RemoveGalleryPhoto} from './gallery-photos';
const originals=[13,18,12,17,2,14,10].map(art);
const pad=(n:number)=>String(n).padStart(2,'0');
export function GalleryV4(){
 const {works,attrs}=useOrderedGallery(originals);
 const [active,setActive]=useState(0);
 const [opened,setOpened]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null);
 const wall=useRef<HTMLDivElement>(null);
 const move=(d:number)=>setActive(i=>works.length?(i+d+works.length)%works.length:0);
 useEffect(()=>{const el=dialog.current;if(!el)return;if(opened&&!el.open)el.showModal();else if(!opened&&el.open)el.close()},[opened]);
 useEffect(()=>{const el=wall.current;if(!el||!('IntersectionObserver' in window)||matchMedia('(prefers-reduced-motion: reduce)').matches)return;if(el.getBoundingClientRect().top<=window.innerHeight+40){el.classList.add('is-arrived');return}const observer=new IntersectionObserver(([entry])=>{if(entry.isIntersecting){el.classList.add('is-arrived');observer.disconnect()}},{threshold:0});el.classList.add('can-reveal');observer.observe(el);return()=>{observer.disconnect();el.classList.remove('can-reveal')}},[]);
 return <section className="salon-exhibition" id="exhibition" aria-label="Selected artworks">
 <header className="salon-heading"><div><EditableFlow group="gallery-v4-1"><span className="salon-kicker"><Copy id="components/gallery-v4:1">{"01 / THE EXHIBITION"}</Copy></span><h2><Copy id="components.gallery-v4.extra.1">{"Art, in "}</Copy><em><Copy id="components.gallery-v4.extra.2">{"perspective."}</Copy></em></h2></EditableFlow></div><p><Copy id="components/gallery-v4:2">{"Take a moment to look closer."}</Copy><br/><Copy id="components/gallery-v4:3">{"Discover different ways of seeing."}</Copy></p></header>
 <div className="salon-wall" ref={wall}>
 {works.map((n,i)=><figure className={'salon-piece salon-piece-'+i} key={n} {...attrs(n)} style={{'--order':i} as React.CSSProperties}><button className="salon-art" aria-label={`View artwork ${i+1}`} onClick={()=>{setActive(i);setOpened(true)}}><EditableImage field="components.gallery-v4.image.3" src={n} alt={`Selected artwork ${i+1}`} sizes="(max-width: 600px) 90vw, (max-width: 1000px) 45vw, 30vw" loading="lazy" draggable={false}/><span className="salon-expand" aria-hidden="true">↗</span></button><figcaption><span><Copy id="components.gallery-v4.extra.4">{"FIG. "}</Copy>{pad(i+1)}</span><span><Copy id="components.gallery-v4.extra.5">{"VIEW WORK ↗"}</Copy></span></figcaption><RemoveGalleryPhoto src={n}/></figure>)}
 <div className="salon-note"><EditableFlow group="gallery-v4-2"><span className="salon-kicker"><Copy id="components/gallery-v4:4">{"A MOMENT WITH ART"}</Copy></span><p><Copy id="components.gallery-v4.extra.6">{"Look"}</Copy><br/><em><Copy id="components.gallery-v4.extra.7">{"closer."}</Copy></em></p><span className="salon-kicker"><Copy id="components/gallery-v4:5">{`A SELECTION OF WORKS / ${pad(works.length)}`}</Copy></span></EditableFlow></div>
 </div>
 <AddGalleryPhoto/><div className="salon-end"><EditableFlow group="gallery-v4-3"><span><Copy id="components/gallery-v4:6">{"SELECTED ARTWORKS"}</Copy></span><Link href="/#art-perspectives"><Copy id="components/gallery-v4:7">{"Explore art &amp; perspectives ↗"}</Copy></Link></EditableFlow></div>
 <dialog ref={dialog} className="salon-viewer" aria-label="Artwork viewer" onCancel={()=>setOpened(false)} onClose={()=>setOpened(false)} onClick={e=>{if(e.target===e.currentTarget)setOpened(false)}} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1)}}}><div className="salon-viewer-inner"><button className="salon-close" onClick={()=>setOpened(false)} aria-label="Close artwork"><Copy id="components.gallery-v4.extra.8">{"×"}</Copy></button>{works.length>0&&<EditableImage field="components.gallery-v4.image.3" key={active} src={works[Math.min(active,works.length-1)]} alt={`Selected artwork ${active+1}`} sizes="90vw" loading="lazy"/>}<div className="salon-viewer-nav"><button onClick={()=>move(-1)} aria-label="Previous artwork">←</button><span>{pad(active+1)} / {pad(works.length)}</span><button onClick={()=>move(1)} aria-label="Next artwork">→</button></div></div></dialog>
 </section>
}
export function RoomsV4(){const [active,setActive]=useState(0);return <div className="v4-rooms">{services.map((s,i)=><article key={s.title} className={active===i?'room-active':''}><EditableImage field="components.gallery-v4.image.10" src={art(s.image)} alt="Art in an interior" sizes="(max-width: 900px) 100vw, 60vw" loading="eager"/><button className="v4-room-select" aria-expanded={active===i} onClick={()=>setActive(i)}><span>0{i+1} / 03</span><span>{active===i?'−':'+'}</span><h3><Copy id={`service.${i}.title`}>{s.title}</Copy></h3></button><div className="v4-room-copy" inert={active!==i}><div className="v4-room-copy-inner"><EditableFlow group={`gallery-v4-4-${i}`}><p><Copy id={`service.${i}.body`}>{s.body}</Copy></p><Link href={`/services#service-${i+1}`}><Copy id="components/gallery-v4:8">{"Discover service ↗"}</Copy></Link></EditableFlow></div></div></article>)}</div>}
