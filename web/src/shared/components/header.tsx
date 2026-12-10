import {BrandLogo} from './brand-logo';
import Link from 'next/link';
import {Copy} from './copy';
import MobileMenu from './mobile-menu';
import ThemeToggle from './theme-toggle';
import {NavigationLinks} from './navigation-links';
export function Header(){return <header className="header"><div className="wrap nav"><Link className="wordmark" href="/"><BrandLogo/></Link><nav className="navlinks" aria-label="Main navigation"><NavigationLinks/></nav><div className="nav-actions"><ThemeToggle compact/><Link href="/contact" className="button"><Copy id="components.site.extra.1">{"Get in touch "}</Copy><span>↗</span></Link><MobileMenu/></div></div></header>}
