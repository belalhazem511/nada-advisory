import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/config/env.public';
import { PUBLIC_ROUTES } from '@/shared/constants/routes';

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_ROUTES.map((route) => ({
    url: `${SITE_URL}${route}`,
    lastModified: new Date(),
    changeFrequency: route === '/' ? 'weekly' : 'monthly',
    priority: route === '/' ? 1 : 0.8,
  }));
}
