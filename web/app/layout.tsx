import type { Metadata } from "next";
import "./globals.css";
import {read,authorized} from '../lib/store';
import {ContentProvider} from "../components/content";
import {VisualToolbar} from '../components/visual-editor';
import MotionDirector from "../components/motion";
import { Header, Footer } from "../components/site";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://nadaadvisory.com";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Nada Advisory | Contemporary Art Advisory",
    template: "%s | Nada Advisory",
  },
  description: "Boutique art advisory and curation practice connecting contemporary art with businesses, interior professionals and private collectors in Montreal.",
  applicationName: "Nada Advisory",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "en_CA",
    url: "/",
    siteName: "Nada Advisory",
    title: "Nada Advisory | Contemporary Art Advisory",
    description: "Boutique art advisory and curation practice connecting contemporary art with businesses, interior professionals and private collectors in Montreal.",
    images: [{ url: "/brand/nada-logo.png", width: 1200, height: 630, alt: "Nada Advisory" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Nada Advisory | Contemporary Art Advisory",
    description: "Boutique art advisory and curation practice in Montreal.",
    images: ["/brand/nada-logo.png"],
  },
  icons: { icon: "/brand/favicon.png", apple: "/brand/favicon.png" },
  robots: { index: true, follow: true },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const s=await read(); const admin=await authorized();
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Inter:wght@400;500;600&display=swap" />
      </head>
      <body suppressHydrationWarning>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <ContentProvider admin={admin} initial={{copy:s.copy,visualCopy:s.visualCopy??{},visualImages:s.visualImages??{},layouts:s.layouts??{},galleryPhotos:s.galleryPhotos??{},removedPhotos:s.removedPhotos??{},restoredPages:s.restoredPages??{}}}><Header/><MotionDirector/><div id="main-content">{children}</div><Footer/><VisualToolbar/></ContentProvider>
      </body>
    </html>
  );
}
