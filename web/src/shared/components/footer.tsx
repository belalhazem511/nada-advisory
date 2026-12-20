import {BrandLogo} from './brand-logo';
import Link from 'next/link';
import {Copy} from './copy';
import {NavigationLinks} from './navigation-links';
import {DeveloperCredit} from './developer-credit';
export function Footer(){return <footer className="footer"><div className="wrap"><div className="footer-top"><Link className="wordmark" href="/"><BrandLogo onDark/></Link><nav className="footerlinks" aria-label="Footer navigation"><NavigationLinks/></nav><p><Copy id="components.site.extra.4">{"Based in Montreal, Canada"}</Copy></p></div><div className="footer-bottom"><span>© {new Date().getFullYear()}{" "}<Copy id="components.site.extra.5">{"Nada Advisory"}</Copy></span><span><Copy id="components.site.extra.6">{"Contemporary art · Considered connections"}</Copy></span><DeveloperCredit/></div></div></footer>}
