import {EditableFlow} from '@/shared/components/editable-flow';
// private-gallery-tours-2 — Tour story. JSX moved verbatim from lib/section-catalog.tsx.
import {Copy} from '@/shared/components/copy';
import {EditableImage} from '@/shared/components/editable-image';
import {art} from '@/shared/utils/artwork';

export function toursStory(){return <section id="page-content" className="wrap ed-about-story"><EditableFlow group="story-columns"><div className="ed-copy" data-reveal><EditableFlow group="story-1"><span className="eyebrow"><Copy id="app/private-gallery-tours/page:5">{"A PERSONAL ART EXPERIENCE"}</Copy></span><h2><Copy id="app/private-gallery-tours/page:6">{"Take a moment"}</Copy><em><Copy id="app/private-gallery-tours/page:7">{"to look closer."}</Copy></em></h2><p><Copy id="app/private-gallery-tours/page:8">{"Discover local artists, explore different styles and develop a better understanding of the art that resonates with your interests and personal taste."}</Copy></p></EditableFlow></div><figure className="ed-photo" data-reveal><EditableImage field="app.private-gallery-tours.page.image.4" src={art(3)} alt="Visitors discovering artworks in a gallery" sizes="(max-width: 900px) 100vw, 45vw" loading="lazy"/></figure></EditableFlow></section>}
