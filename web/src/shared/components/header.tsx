import Link from 'next/link';
import {Copy} from './copy';
import MobileMenu from './mobile-menu';
import {nav} from '../constants/navigation';
export function Header(){return <header className="header"><div className="wrap nav"><Link className="wordmark" href="/"><img src="/brand/nada-logo.png" alt="Nada Advisory" width={160} height={73}/></Link><nav className="navlinks" aria-label="Main navigation">{nav.map(([name,path])=><Link key={path} href={path}><Copy id={`nav.${path}`}>{name}</Copy></Link>)}</nav><Link href="/contact" className="button"><Copy id="components.site.extra.1">{"Get in touch "}</Copy><span>↗</span></Link><MobileMenu items={nav}/></div></header>}
