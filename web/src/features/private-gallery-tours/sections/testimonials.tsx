import {EditableFlow} from '@/shared/components/editable-flow';
// private-gallery-tours-4 — Testimonials. JSX moved verbatim from lib/section-catalog.tsx.
import Testimonials,{ReviewWindow} from '@/features/reviews/components/testimonials';
import {Copy} from '@/shared/components/copy';
import RequestForm from '@/features/requests/components/request-form';

export function toursTestimonials(){return <section id="testimonials" className="ed-review wrap"><div data-reveal><ReviewWindow><EditableFlow group="testimonials-1"><span className="eyebrow"><Copy id="app/private-gallery-tours/page:11">{"CLIENT EXPERIENCES"}</Copy></span><h2><Copy id="app.private-gallery-tours.page.extra.8">{"Art through "}</Copy><em><Copy id="app.private-gallery-tours.page.extra.9">{"your eyes."}</Copy></em></h2></EditableFlow><Testimonials/></ReviewWindow></div><details className="ed-review-form"><summary><Copy id="app/private-gallery-tours/page:12">{"Share your experience"}</Copy><span>+</span></summary><RequestForm kind="review"/></details></section>}
