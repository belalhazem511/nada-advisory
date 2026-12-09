import {EditableFlow} from '@/shared/components/editable-flow';
// artwork-walk section. JSX moved verbatim from lib/section-catalog.tsx.
import Link from 'next/link';
import {ArtworkWalk} from '@/features/gallery/components/gallery-photos';
import {Copy} from '@/shared/components/copy';
import {art} from '@/shared/utils/artwork';

export function homeArtworkWalk(){return <section id="art-perspectives" className="v4-walk discovery-section"><div className="wrap v4-section-title"><EditableFlow group="artwork-walk-1"><span className="eyebrow"><Copy id="app/page:19">{"04 / ART & PERSPECTIVES"}</Copy></span><h2><Copy id="app.page.extra.13">{"A world of "}</Copy><em><Copy id="app.page.extra.14">{"discovery."}</Copy></em></h2><Link href="#perspectives-details" className="v4-link"><Copy id="app/page:20">{"Explore perspectives ↗"}</Copy></Link></EditableFlow></div><ArtworkWalk original={[12,13,6,14,18,17,10].map(art)}/><div className="wrap v4-track-note"><Copy id="app/page:22">{"EXPLORE THE COLLECTION"}</Copy></div></section>}
