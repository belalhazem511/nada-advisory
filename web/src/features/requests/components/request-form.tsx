'use client';
import {useRef,useState} from 'react';
import {Copy} from '@/shared/components/copy';
import {createSubmission} from '@/services/submissions';

type Feedback={type:'success'|'error';message:string}|null;
export default function RequestForm({kind}:{kind:'contact'|'tour'|'review'}){
 const review=kind==='review';
 const [busy,setBusy]=useState(false);
 const [feedback,setFeedback]=useState<Feedback>(null);
 const submitting=useRef(false);
 return <form className="form" noValidate onInput={event=>{(event.target as HTMLElement).removeAttribute('aria-invalid');if(feedback?.type==='error')setFeedback(null)}} onSubmit={async event=>{
  event.preventDefault();
  if(submitting.current)return;
  const form=event.currentTarget;
  if(!form.checkValidity()){
   const invalidFields=Array.from(form.querySelectorAll<HTMLElement>(':invalid'));
   invalidFields.forEach(field=>field.setAttribute('aria-invalid','true'));
   invalidFields[0]?.focus();
   setFeedback({type:'error',message:'A few details are missing or need attention. Please review the highlighted fields and try again.'});
   return;
  }
  submitting.current=true;
  const data=Object.fromEntries(new FormData(form));
  setBusy(true);setFeedback(null);
  try{
   await createSubmission({...data,kind,consent:data.consent==='on'},'We could not send your request. Please try again.');
   form.reset();
   setFeedback({type:'success',message:review?'Thank you for sharing your experience. Your review is now awaiting approval.':'Thank you. Your message has been received, and we will be in touch soon.'});
  }catch(e){setFeedback({type:'error',message:e instanceof Error?e.message:'Something went wrong. Please try again in a moment.'})}
  finally{submitting.current=false;setBusy(false)}
 }}>
  <label><Copy id="form.name">{review?'Display name':'Name'}</Copy><input required name="name" autoComplete="name" maxLength={120}/></label>
  <label><Copy id="form.email">Email</Copy><input type="email" name="email" autoComplete="email" required maxLength={254} inputMode="email"/></label>
  {kind==='tour'&&<div className="fieldrow"><label><Copy id="form.date">Preferred date</Copy><input type="date" name="date" required/></label><label><Copy id="form.time">Preferred time (Montreal)</Copy><input type="time" name="time" required/></label></div>}
  {kind==='contact'&&<label><Copy id="form.topic">Service or topic</Copy><select name="topic" defaultValue="General enquiry"><option>General enquiry</option><option>Business art procurement</option><option>Interior project curation</option><option>Private collection advisory</option></select></label>}
  <label><Copy id="form.message">{review?'Your review':kind==='tour'?'Additional notes (optional)':'Your message'}</Copy><textarea name="message" required={kind!=='tour'} maxLength={5000}/></label>
  <label className="consent"><input type="checkbox" required name="consent"/><Copy id="form.consent">{review?'I agree that my review may be published after approval. My email will remain private.':'I agree to be contacted about this request.'}</Copy></label>
  <button type="submit" disabled={busy} className="button dark"><Copy id="form.submit">{review?'Submit review':kind==='tour'?'Request a tour':'Send enquiry'}</Copy> <span>{busy?'…':'↗'}</span></button>
  <input name="website" tabIndex={-1} autoComplete="off" hidden style={{display:'none'}}/>
  <div className={`form-feedback ${feedback?`is-${feedback.type}`:''}`} role={feedback?.type==='error'?'alert':'status'} aria-live={feedback?.type==='error'?'assertive':'polite'} aria-atomic="true">
   {busy?<><span className="feedback-mark" aria-hidden="true">·</span><span>Sending your request…</span></>:feedback&&<><span className="feedback-mark" aria-hidden="true">{feedback.type==='success'?'✓':'!'}</span><span>{feedback.message}</span></>}
  </div>
 </form>
}
