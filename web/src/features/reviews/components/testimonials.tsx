'use client';
import {useEffect,useState,createContext,useContext,type ReactNode} from 'react';
import {useVisual} from '@/shared/context/visual';
import {Copy} from '@/shared/components/copy';
import {listPublishedReviews} from '@/services/submissions';
import type {ReviewDto} from '@/shared/types/api';
type Review=ReviewDto;
const Reviews=createContext<Review[]>([]);
export function ReviewWindow({children}:{children:ReactNode}){const {editing}=useVisual();const [rows,setRows]=useState<Review[]>([]);useEffect(()=>{let live=true;listPublishedReviews().then(v=>{if(live)setRows(v)}).catch(()=>{});return()=>{live=false}},[]);if(!rows.length&&!editing)return null;return <Reviews.Provider value={rows}><div className="public-review-window">{children}</div></Reviews.Provider>}
// Only the presentation changes; approved reviews still come from ReviewWindow.
function ReviewCard({review,position,leaving=false}:{review:Review;position:number;leaving?:boolean}){
 return <blockquote className={`review-paper ${leaving?'review-paper-out':'review-paper-current'}`} aria-hidden={leaving||undefined}>
  <div className="review-card-top">
   <span aria-hidden="true" className="review-quote">“</span>
   <span className="review-card-kicker" aria-hidden="true"><Copy id="reviews.card.kicker">CLIENT EXPERIENCE / </Copy>{String(position+1).padStart(2,'0')}</span>
  </div>
  <p className="review-message" tabIndex={leaving ? -1 : 0} aria-label="Review text">{review.message}</p>
  {review.name&&<cite>{review.name}</cite>}
 </blockquote>
}

export default function Testimonials(){
 const rows=useContext(Reviews);
 const [deck,setDeck]=useState<{index:number;previous:number|null;direction:number;revision:number}>({index:0,previous:null,direction:1,revision:0});
 const current=Math.min(deck.index,Math.max(0,rows.length-1));
 const previous=deck.previous;
 useEffect(()=>{
  if(previous===null)return;
  const timeout=window.setTimeout(()=>setDeck(state=>state.revision===deck.revision?{...state,previous:null}:state),680);
  return()=>window.clearTimeout(timeout);
 },[previous,deck.revision]);
 const change=(delta:number)=>setDeck(state=>{
  const index=Math.min(state.index,Math.max(0,rows.length-1));
  const next=Math.max(0,Math.min(rows.length-1,index+delta));
  return next===index?state:{index:next,previous:index,direction:delta,revision:state.revision+1};
 });
 if(!rows.length)return null;
 const leaving=previous!==null&&previous!==current?rows[previous]:undefined;
 return <div className="review-carousel review-editorial-deck" aria-label="Client testimonials">
  <div className={`review-deck-stage ${deck.direction<0?'review-deck-backward':'review-deck-forward'} ${rows.length>1?'review-deck-stacked':''}`}>
   <div className="review-deck-live" aria-live="polite" aria-atomic="true">
    <ReviewCard key={rows[current].id} review={rows[current]} position={current}/>
   </div>
   {leaving&&<div key={`leaving-${deck.revision}`} className="review-deck-exit" aria-hidden="true" inert><ReviewCard review={leaving} position={previous!} leaving/></div>}
  </div>
  {rows.length>1&&<>
   <div className="review-deck-side-controls" aria-label="Review navigation">
    <button type="button" aria-label="Previous review" disabled={current===0} onClick={()=>change(-1)}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7"/></svg></button>
    <button type="button" aria-label="Next review" disabled={current===rows.length-1} onClick={()=>change(1)}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7"/></svg></button>
   </div>
   <div className="review-deck-pagination"><span>{String(current+1).padStart(2,'0')} / {String(rows.length).padStart(2,'0')}</span><progress aria-label="Review progress" value={current+1} max={rows.length}/></div>
  </>}
 </div>
}
