import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: process.env.SITE_URL ?? 'https://genryu-japan.com',
  // /articles/ma を articles/ma.html として書き出す。末尾に / が付くURLへの転送を、リンクのたびに起こさないため
  trailingSlash: 'never',
  build: { format: 'file' },
  // 作業用の置き場をリポジトリの中に置く。T3の試験環境では node_modules が読み取り専用になるため
  cacheDir: './.cache/astro',
  vite: { cacheDir: './.cache/vite' },
  integrations: [sitemap()], // noindex のページは scripts/finish-sitemap.mjs が外す
});
