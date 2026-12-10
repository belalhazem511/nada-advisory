import {EditableFlow} from '@/shared/components/editable-flow';
// about-glass section. JSX moved verbatim from lib/section-catalog.tsx.
import Link from 'next/link';
import {Copy} from '@/shared/components/copy';
import {EditableImage} from '@/shared/components/editable-image';
import {art} from '@/shared/utils/artwork';

export function homeAboutGlass(){return <section className="v4-story"><div className="v4-story-photo"><EditableImage field="app.page.image.4" src={art(3)} alt="Visitors exploring an art exhibition" sizes="100vw" data-parallax loading="lazy"/></div><div className="v4-story-glass"><EditableFlow group="about-glass-1"><span className="v4-overline"><Copy id="app/page:7">{"02 / THE PRACTICE"}</Copy></span><h2><Copy id="app.page.extra.5">{"Art is a"}</Copy>{" "}<em><Copy id="app.page.extra.6">{"thoughtful"}</Copy></em>{" "}<Copy id="app.page.extra.7">{"process."}</Copy></h2><p><Copy id="app/page:8">{"Based in Montreal, Nada Ahmed helps clients navigate the process of discovering, sourcing and acquiring contemporary artwork."}</Copy></p><Link href="/about" className="v4-link"><Copy id="app/page:9">{"Meet Nada Advisory ↗"}</Copy></Link></EditableFlow></div></section>}
