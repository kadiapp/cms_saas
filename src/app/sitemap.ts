import { MetadataRoute } from 'next';
import { supabase } from '@/api/supabase';

export const revalidate = 86400; // Rebuild sitemap once per day (86,400s) to conserve Vercel data cache writes

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = 'https://cms1500claimbilling.com';

  // Fetch all articles from the Knowledge Base
  const { data: articles, error } = await supabase
    .from('knowledge_base')
    .select('slug, published_at')
    .order('published_at', { ascending: false });

  // Base static routes
  const routes: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: `${baseUrl}/cms-1500-box-instructions`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/blog`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/pricing`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/about`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/contact`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/terms`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${baseUrl}/refund-policy`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.5,
    },
  ];

  // Dynamically append all blog articles
  if (error) console.error('Sitemap DB Error:', error);
  if (articles) {
    const articleRoutes = articles.map((article) => ({
      url: `${baseUrl}/${article.slug}`,
      lastModified: new Date(article.published_at),
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    }));
    
    return [...routes, ...articleRoutes];
  }

  return routes;
}
