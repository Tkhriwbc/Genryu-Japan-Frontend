import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// 本番ドメイン取得後は SITE_URL を https://genryu-japan.com に
const site = process.env.SITE_URL ?? 'https://genryu-japan-frontend.pages.dev';

export default defineConfig({
  site,
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  integrations: [sitemap({ filter: (page) => !page.endsWith('/404/') })],
});
