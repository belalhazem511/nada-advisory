// Dead components, kept verbatim until the dead-code step. Nothing renders them.
import Link from 'next/link';
import {Copy} from '@/shared/components/copy';
import {EditableImage} from '@/shared/components/editable-image';
import {art} from '@/shared/utils/artwork';
import {services} from '@/shared/constants/services';
export function ServiceCards(){return <div className="services">{services.map((s,i)=><article className="service" key={s.title}><span className="index">0{i+1}<Copy id="components.site.extra.7">{"/ ADVISORY"}</Copy></span><EditableImage field="components.site.image.8" src={art(s.image)} alt="Selected artwork in an art setting" sizes="(max-width: 600px) 100vw, (max-width: 1000px) 50vw, 33vw" loading="lazy"/><h3><Copy id={`service.${i}.title`}>{s.title}</Copy></h3><p><Copy id={`service.${i}.body`}>{s.body}</Copy></p><Link className="textlink" href={`/services#service-${i+1}`}><Copy id="components.site.extra.9">{"Explore service ↗"}</Copy></Link></article>)}</div>}
export function ArtGrid(){return <div className="artgrid">{[{n:2,t:'Contemporary art'},{n:13,t:'Inuit art'},{n:7,t:'Photography & exhibitions'},{n:17,t:'Sculpture'}].map(a=><figure key={a.n}><EditableImage field="components.site.image.10" src={art(a.n)} alt={a.t+' — selected visual'} sizes="(max-width: 600px) 50vw, (max-width: 1000px) 33vw, 22vw" loading="lazy"/><figcaption><Copy id={`art.category.${a.n}`}>{a.t}</Copy></figcaption></figure>)}</div>}
export function SubHero({label,title,description}:{label:string;title:string;description?:string}){return <section className="wrap subhero enter"><span className="eyebrow">{label}</span><h1>{title}</h1>{description&&<p>{description}</p>}</section>}
