import type { Metadata } from "next";
import "./globals.css";
import {read,authorized} from '../lib/store';
import {ContentProvider} from "../components/content";
import {VisualToolbar} from '../components/visual-editor';
import MotionDirector from "../components/motion";
import { Header, Footer } from "../components/site";

export const metadata: Metadata = {
  title: "Nada Advisory | Contemporary Art Advisory",
  description: "Boutique art advisory and curation practice connecting contemporary art with businesses, interior professionals and private collectors.",
  icons: { icon: "/brand/favicon.png" },
  keywords: ["art advisory", "art curation", "contemporary art", "art procurement", "private gallery tours", "Montreal art"],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const s=await read(); const admin=await authorized();
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Inter:wght@400;500;600&display=swap" />
      </head>
      <body suppressHydrationWarning>
        <ContentProvider admin={admin} initial={{copy:s.copy,visualCopy:s.visualCopy??{},visualImages:s.visualImages??{},layouts:s.layouts??{},galleryPhotos:s.galleryPhotos??{},removedPhotos:s.removedPhotos??{},restoredPages:s.restoredPages??{}}}><Header/><MotionDirector/>{children}<Footer/><VisualToolbar/></ContentProvider>
      </body>
    </html>
  );
}
