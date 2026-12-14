import type { Metadata } from 'next';
import { SITE_URL } from './env.public';

const socialImage = new URL('/brand/nada-logo.png', SITE_URL).toString();

export function canonicalUrl(route: string): string {
  return new URL(route, SITE_URL).toString();
}

export function pageMetadata(route: string, title: string, description: string): Metadata {
  const url = canonicalUrl(route);
  const socialTitle = `${title} | Nada Advisory`;

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      locale: 'en_CA',
      url,
      siteName: 'Nada Advisory',
      title: socialTitle,
      description,
      images: [{ url: socialImage, width: 2048, height: 341, alt: 'Nada Advisory' }],
    },
    twitter: {
      card: 'summary_large_image',
      title: socialTitle,
      description,
      images: [socialImage],
    },
  };
}
