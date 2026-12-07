// services-2 — Service navigation. JSX moved verbatim from lib/section-catalog.tsx.
import {Copy} from '@/shared/components/copy';
import {services} from '@/shared/constants/services';

export function servicesNavigation(){return <nav id="page-content" className="ed-service-index wrap" aria-label="Services">{services.map((s,i)=><a key={s.title} href={`#service-${i+1}`}><span>0{i+1}</span><Copy id={`service.${i}.title`}>{s.title}</Copy><b>↓</b></a>)}</nav>}
