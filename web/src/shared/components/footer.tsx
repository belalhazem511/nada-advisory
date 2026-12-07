import {BrandLogo} from './brand-logo';
import Link from 'next/link';
import {Copy} from './copy';
import {nav} from '../constants/navigation';
export function Footer(){return <footer className="footer"><div className="wrap"><div className="footer-top"><Link className="wordmark" href="/"><BrandLogo onDark/></Link><nav className="footerlinks" aria-label="Footer navigation">{nav.map(([name,path])=><Link key={path} href={path}><Copy id={`nav.${path}`}>{name}</Copy></Link>)}</nav><p><Copy id="components.site.extra.4">{"Based in Montreal, Canada"}</Copy></p></div><div className="footer-bottom"><span>© {new Date().getFullYear()}{" "}<Copy id="components.site.extra.5">{"Nada Advisory"}</Copy></span><span><Copy id="components.site.extra.6">{"Contemporary art · Considered connections"}</Copy></span></div></div></footer>}
