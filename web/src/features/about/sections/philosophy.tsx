import {EditableFlow} from '@/shared/components/editable-flow';
// about-2 — Philosophy. JSX moved verbatim from lib/section-catalog.tsx.
import {Copy} from '@/shared/components/copy';

export function aboutPhilosophy(){return <section id="page-content" className="ed-statement wrap" data-reveal><EditableFlow group="philosophy-1"><span className="eyebrow"><Copy id="app/about/page:1">{"OUR PHILOSOPHY"}</Copy></span><h2><Copy id="app/about/page:2">{"Acquiring and incorporating art should be a"}</Copy><em><Copy id="app/about/page:3">{"thoughtful process."}</Copy></em></h2></EditableFlow></section>}
