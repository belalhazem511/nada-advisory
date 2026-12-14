import type { MetadataRoute } from 'next';
import { canonicalUrl } from '@/config/seo';
import { PUBLIC_ROUTES } from '@/shared/constants/routes';

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_ROUTES.map((route) => ({
    url: canonicalUrl(route),
    changeFrequency: route === '/' ? 'weekly' : 'monthly',
    priority: route === '/' ? 1 : 0.8,
  }));
}
