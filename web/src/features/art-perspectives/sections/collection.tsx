import {EditableFlow} from '@/shared/components/editable-flow';
// art-perspectives-3 — Art collection. JSX moved verbatim from lib/section-catalog.tsx.
import {Copy} from '@/shared/components/copy';
import PerspectiveGallery from '@/features/gallery/components/perspective-gallery';

export function artPerspectivesCollection(){return <section className="wrap ed-collection"><div className="ed-collection-title"><EditableFlow group="collection-1"><span className="eyebrow"><Copy id="app/art-perspectives/page:3">{"SELECTED VISUALS"}</Copy></span><p><Copy id="app/art-perspectives/page:4">{"Take a closer look ↘"}</Copy></p></EditableFlow></div><PerspectiveGallery/></section>}
