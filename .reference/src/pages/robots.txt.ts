import type { APIRoute } from 'astro';
import { VIEW } from '../lib/content';
export const GET: APIRoute = ({ site }) =>
  new Response(
    VIEW === 'preview'
      ? 'User-agent: *\nDisallow: /\n'
      : `User-agent: *\nAllow: /\n\nSitemap: ${new URL('sitemap-index.xml', site)}\n`,
  );
