import {EditableFlow} from '@/shared/components/editable-flow';
// private-gallery-tours-3 — Booking form. JSX moved verbatim from lib/section-catalog.tsx.
import {Copy} from '@/shared/components/copy';
import {EditableImage} from '@/shared/components/editable-image';
import RequestForm from '@/features/requests/components/request-form';
import {art} from '@/shared/utils/artwork';

export function toursBookingForm(){return <section id="tour-request" className="ed-form-section"><EditableFlow group="booking-columns"><div className="ed-form-intro" data-reveal><EditableFlow group="booking-form-1"><span className="eyebrow"><Copy id="app/private-gallery-tours/page:9">{"YOUR VISIT / MONTRÉAL"}</Copy></span><h2><Copy id="app.private-gallery-tours.page.extra.5">{"Plan your "}</Copy><em><Copy id="app.private-gallery-tours.page.extra.6">{"visit."}</Copy></em></h2><p><Copy id="app/private-gallery-tours/page:10">{"Share your preferred date and time. A request is not a confirmed booking."}</Copy></p></EditableFlow><EditableImage field="app.private-gallery-tours.page.image.7" src={art(4)} alt="Artwork displayed in a gallery space" sizes="(max-width: 900px) 100vw, 45vw" loading="lazy"/></div><div className="ed-form-panel" data-reveal><RequestForm kind="tour"/></div></EditableFlow></section>}
