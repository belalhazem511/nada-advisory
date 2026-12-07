import {EditableFlow} from '@/shared/components/editable-flow';
// about-4 — Immersive art. JSX moved verbatim from lib/section-catalog.tsx.
import {Copy} from '@/shared/components/copy';
import {EditableImage} from '@/shared/components/editable-image';
import {art} from '@/shared/utils/artwork';

export function aboutImmersiveArt(){return <section className="ed-immersive"><EditableImage field="app.about.page.image.2" src={art(9)} alt="Curated artwork on a gallery wall" sizes="100vw" loading="lazy"/><div className="ed-glass" data-reveal><EditableFlow group="immersive-art-1"><span><Copy id="app/about/page:11">{"THE ART OF LOOKING"}</Copy></span><h2><Copy id="app/about/page:12">{"Art belongs in"}</Copy><em><Copy id="app/about/page:13">{"the spaces we inhabit."}</Copy></em></h2></EditableFlow></div></section>}
