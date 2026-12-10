import {EditableFlow} from '@/shared/components/editable-flow';
// art-perspectives-2 — Areas of interest. JSX moved verbatim from lib/section-catalog.tsx.
import {Copy} from '@/shared/components/copy';

const interests=['Contemporary Canadian art','Emerging artists','Inuit art','Contemporary photography','Sculpture and three-dimensional works'];

export function artPerspectivesAreasOfInterest(){return <section id="perspectives-details" className="wrap ed-interests" data-reveal><EditableFlow group="areas-of-interest-1"><span className="eyebrow"><Copy id="app/art-perspectives/page:1">{"AREAS OF INTEREST"}</Copy></span><h2><Copy id="app/art-perspectives/page:2">{"Different ways"}</Copy><em><Copy id="app.art-perspectives.page.extra.1">{"of seeing."}</Copy></em></h2></EditableFlow><div><EditableFlow group="interest-list">{interests.map((s,i)=><p key={s}><span>0{i+1}</span><Copy id={`interest.${i}`}>{s}</Copy></p>)}</EditableFlow></div></section>}
