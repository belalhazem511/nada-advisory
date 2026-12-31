import { OrderEditor } from '@/features/editor/components/order-editor';
import type { Metadata } from 'next';
import './globals.css';
import { Cormorant_Garamond, Inter } from 'next/font/google';
import { read, authorized, publicVisualData } from '../../lib/store';
import { ContentProvider } from '@/shared/context/content-provider';
import { VisualToolbar } from '../features/editor/components/visual-toolbar';
import MotionDirector from '@/shared/components/motion-director';
import { Header } from '@/shared/components/header';
import { Footer } from '@/shared/components/footer';
import { SITE_URL } from '@/config/env.public';
import { headers } from 'next/headers';

export const dynamic = 'force-dynamic';

const serif = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-serif',
});
const sans = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
  variable: '--font-sans',
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Nada Advisory | Contemporary Art Advisory',
    template: '%s | Nada Advisory',
  },
  description:
    'Boutique art advisory and curation practice connecting contemporary art with businesses, interior professionals and private collectors in Montreal.',
  applicationName: 'Nada Advisory',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    locale: 'en_CA',
    url: '/',
    siteName: 'Nada Advisory',
    title: 'Nada Advisory | Contemporary Art Advisory',
    description:
      'Boutique art advisory and curation practice connecting contemporary art with businesses, interior professionals and private collectors in Montreal.',
    images: [{ url: '/brand/nada-logo.png', width: 2048, height: 341, alt: 'Nada Advisory' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Nada Advisory | Contemporary Art Advisory',
    description: 'Boutique art advisory and curation practice in Montreal.',
    images: ['/brand/nada-logo.png'],
  },
  icons: { icon: '/brand/favicon.png', apple: '/brand/favicon.png' },
  robots:
    process.env.VERCEL_ENV === 'preview'
      ? { index: false, follow: false }
      : { index: true, follow: true },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const s = await read();
  const admin = await authorized();
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const initial = admin
    ? {
        copy: s.copy,
        visualCopy: s.visualCopy ?? {},
        visualImages: s.visualImages ?? {},
        layouts: s.layouts ?? {},
        galleryPhotos: s.galleryPhotos ?? {},
        removedPhotos: s.removedPhotos ?? {},
        restoredPages: s.restoredPages ?? {},
        media: s.media ?? {},
      }
    : publicVisualData(s);
  return (
    <html
      suppressHydrationWarning
      lang="en"
      className={`${serif.variable} ${sans.variable}`}
      data-scroll-behavior="smooth"
      data-theme="light"
    >
      <body suppressHydrationWarning>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `(()=>{try{const saved=localStorage.getItem("nada-theme-choice");const theme=saved==="dark"?"dark":"light";document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;}catch(e){}try{if(sessionStorage.getItem("nada-entrance"))document.documentElement.dataset.entrance="done";else sessionStorage.setItem("nada-entrance","1");}catch(e){}})();`,
          }}
        />
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <ContentProvider admin={admin} initial={initial}>
          <Header />
          <MotionDirector />
          <div id="main-content" tabIndex={-1}>
            {children}
          </div>
          <Footer />
          <VisualToolbar />
          <OrderEditor />
        </ContentProvider>
      </body>
    </html>
  );
}
