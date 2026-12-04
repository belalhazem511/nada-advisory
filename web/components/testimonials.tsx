'use client';
import {useEffect,useState,createContext,useContext,type ReactNode} from 'react';
type Review={id:string;name:string;message:string};
const Reviews=createContext<Review[]>([]);
export function ReviewWindow({children}:{children:ReactNode}){const [rows,setRows]=useState<Review[]>([]);useEffect(()=>{let live=true;fetch('/api/submissions',{cache:'no-store'}).then(r=>r.ok?r.json():[]).then(v=>{if(live&&Array.isArray(v))setRows(v)}).catch(()=>{});return()=>{live=false}},[]);if(!rows.length)return null;return <Reviews.Provider value={rows}><div className="public-review-window">{children}</div></Reviews.Provider>}
export default function Testimonials(){
 const rows=useContext(Reviews);
 const [size,setSize]=useState(3);
 const [page,setPage]=useState(0);
 const [direction,setDirection]=useState(1);
 useEffect(()=>{const small=window.matchMedia('(max-width: 600px)');const medium=window.matchMedia('(max-width: 1000px)');const update=()=>{setSize(small.matches?1:medium.matches?2:3);setPage(0)};update();small.addEventListener('change',update);medium.addEventListener('change',update);return()=>{small.removeEventListener('change',update);medium.removeEventListener('change',update)}},[]);
 const total=Math.max(1,Math.ceil(rows.length/size));const current=Math.min(page,total-1);
 const change=(delta:number)=>{setDirection(delta);setPage(Math.max(0,Math.min(total-1,current+delta)))};
 return <div className="review-carousel" aria-label="Client testimonials"><div className={`review-card-grid ${direction<0?"review-backward":"review-forward"}`} key={`${size}-${current}`} aria-live="polite">{rows.slice(current*size,(current+1)*size).map(r=><blockquote key={r.id}><div className="review-card-top"><span aria-hidden="true" className="review-quote">“</span><span className="review-card-kicker" aria-hidden="true">CLIENT EXPERIENCE</span></div><p>{r.message}</p>{r.name&&<cite>{r.name}</cite>}</blockquote>)}</div>{total>1&&<div className="review-carousel-nav"><span>{String(current+1).padStart(2,'0')} / {String(total).padStart(2,'0')}</span><div><button type="button" aria-label="Previous reviews" disabled={current===0} onClick={()=>change(-1)}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7"/></svg></button><button type="button" aria-label="Next reviews" disabled={current===total-1} onClick={()=>change(1)}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7"/></svg></button></div></div>}</div>
}
