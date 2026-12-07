import type { MetadataRoute } from "next";

const site = process.env.NEXT_PUBLIC_SITE_URL || "https://nadaadvisory.com";
export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ["/", "/about", "/services", "/art-perspectives", "/private-gallery-tours", "/contact"];
  return routes.map((route) => ({
    url: `${site}${route}`,
    lastModified: new Date(),
    changeFrequency: route === "/" ? "weekly" : "monthly",
    priority: route === "/" ? 1 : 0.8,
  }));
}
