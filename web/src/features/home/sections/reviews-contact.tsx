import {EditableFlow} from '@/shared/components/editable-flow';
// reviews-contact section. JSX moved verbatim from lib/section-catalog.tsx.
import Link from 'next/link';
import RequestForm from '@/features/requests/components/request-form';
import Testimonials,{ReviewWindow} from '@/features/reviews/components/testimonials';
import {Copy} from '@/shared/components/copy';

export function homeReviewsContact(){return <><section id="testimonials" className="v13-review-section"><div className="v13-reviews"><ReviewWindow><EditableFlow group="reviews-contact-1"><span className="eyebrow"><Copy id="app/page:26">{"06 / CLIENT EXPERIENCES"}</Copy></span><h2><Copy id="app.reviews.heading.v2">{"What clients say"}</Copy></h2><p><Copy id="app/page:28">{"Share your experience with Nada Advisory."}</Copy></p></EditableFlow><Testimonials/></ReviewWindow><details className="ed-review-form"><summary><Copy id="app.reviews.leave.v2">{"Leave a review"}</Copy><span>+</span></summary><RequestForm kind="review"/></details></div></section><section className="v4-ending v13-ending v13-contact-ending"><div><EditableFlow group="reviews-contact-2"><span className="eyebrow"><Copy id="app.page.extra.20">{"07 / CONTACT"}</Copy></span><h2><Copy id="app.page.extra.21">{"Let's talk"}</Copy><br/><em><Copy id="app.page.extra.22">{"about art."}</Copy></em></h2><Link className="v4-link" href="/contact"><Copy id="app/page:30">{"Start a conversation ↗"}</Copy></Link></EditableFlow></div></section></>}
