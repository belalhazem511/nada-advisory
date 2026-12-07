import {EditableFlow} from '@/shared/components/editable-flow';
// art-wall section. JSX moved verbatim from lib/section-catalog.tsx.
import {Copy} from '@/shared/components/copy';
import {EditableArtWall} from '@/features/gallery/components/gallery-photos';

export function homeArtWall(){return <section className="v6-interlude" aria-label="Art and its context"><div className="v6-interlude-label"><EditableFlow group="art-wall-1"><span><Copy id="app/page:10">{"THE ART OF LOOKING"}</Copy></span><span><Copy id="app/page:11">{"MONTRÉAL / CANADA"}</Copy></span></EditableFlow></div><EditableArtWall><div className="v6-wall-title"><EditableFlow group="art-wall-2"><h2><Copy id="app.page.extra.12">{"Art changes"}</Copy><br/><em><Copy id="app/page:12">{"the way we see."}</Copy></em></h2><p><Copy id="app/page:13">{"Art. People. Spaces."}</Copy></p></EditableFlow></div></EditableArtWall><div className="v6-interlude-label"><span><Copy id="app/page:14">{"FROM THE WORK TO THE WORLD AROUND IT"}</Copy></span><span>↓</span></div></section>}
