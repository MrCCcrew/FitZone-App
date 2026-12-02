import type { MetadataRoute } from "next";
import { getSeoProducts } from "@/lib/seo-catalog";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = "https://fitzoneland.com";
  const pages: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, changeFrequency: "daily", priority: 1.0 },
    { url: `${baseUrl}/memberships`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${baseUrl}/classes`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${baseUrl}/shop`, changeFrequency: "daily", priority: 0.8 },
    { url: `${baseUrl}/trainers`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${baseUrl}/policy`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${baseUrl}/privacy`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${baseUrl}/refund`, changeFrequency: "monthly", priority: 0.3 },
  ];
  const products = await getSeoProducts().catch(() => []);
  for (const p of products) {
    pages.push({ url: `${baseUrl}/shop/${p.id}`, lastModified: p.updatedAt, changeFrequency: "weekly", priority: 0.6 });
  }
  return pages;
}
