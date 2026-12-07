// services-3 — Service details. JSX moved verbatim from lib/section-catalog.tsx.
import {Copy} from '@/shared/components/copy';
import {EditableImage} from '@/shared/components/editable-image';
import Link from 'next/link';
import {art} from '@/shared/utils/artwork';
import {services} from '@/shared/constants/services';

export function servicesDetails(){return <div className="ed-service-list">{services.map((s,i)=><article id={`service-${i+1}`} className="ed-service" key={s.title}><div className="ed-service-image" data-reveal><EditableImage field="app.services.page.image.1" src={art(s.image)} alt="Artwork selected for an advisory context" sizes="(max-width: 900px) 100vw, 45vw" loading="lazy"/><span>0{i+1}</span></div><div className="ed-copy" data-reveal><span className="eyebrow">0{i+1}<Copy id="app.services.page.extra.2">{"/ ADVISORY"}</Copy></span><h2><Copy id={`service.${i}.title`}>{s.title}</Copy></h2><p><Copy id={`service.${i}.body`}>{s.body}</Copy></p><p><Copy id={`service.${i}.detail`}>{s.detail}</Copy></p><Link className="ed-link" href="/contact"><Copy id="app/services/page:1">{"Discuss your project"}</Copy><span>↗</span></Link></div></article>)}</div>}
