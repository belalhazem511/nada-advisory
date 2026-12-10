import {EditableFlow} from '@/shared/components/editable-flow';
// tour-invitation section. JSX moved verbatim from lib/section-catalog.tsx.
import Link from 'next/link';
import {Copy} from '@/shared/components/copy';
import {EditableImage} from '@/shared/components/editable-image';
import {art} from '@/shared/utils/artwork';

export function homeTourInvitation(){return <section className="v4-tour home-tour-invitation"><EditableImage field="app.page.image.16" src={art(1)} alt="Gallery walls displaying framed artwork" sizes="100vw" loading="lazy"/><div className="v4-tour-glass"><EditableFlow group="tour-invitation-1"><span className="v4-overline"><Copy id="app/page:23">{"05 / A PERSONAL INVITATION"}</Copy></span><h2><Copy id="app.page.extra.17">{"Experience art at"}</Copy><br/><em><Copy id="app.page.extra.18">{"your local galleries."}</Copy></em></h2><p><Copy id="app/page:24">{"Discover Montreal's contemporary art galleries through a private guided tour."}</Copy></p><Link className="v4-link" href="/private-gallery-tours"><Copy id="app/page:25">{"Discover private tours"}</Copy><span aria-hidden="true">↗</span></Link></EditableFlow></div></section>}
