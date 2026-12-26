/** 検索に出さないページ（noindex）を、サイトマップから外す。どのページがそうかは、できたHTMLを見て決める */
import fs from 'node:fs';
import path from 'node:path';
const dist = 'dist',
  walk = (d) =>
    fs
      .readdirSync(d, { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const hidden = new Set(
  walk(dist)
    .filter((f) => f.endsWith('.html') && /<meta name="robots" content="noindex"/.test(fs.readFileSync(f, 'utf8')))
    .map((f) => `/${path.relative(dist, f)}`.replace(/\.html$/, '')),
);
for (const f of fs.readdirSync(dist).filter((x) => /^sitemap-\d+\.xml$/.test(x)))
  fs.writeFileSync(
    path.join(dist, f),
    fs
      .readFileSync(path.join(dist, f), 'utf8')
      .replace(/<url><loc>([^<]*)<\/loc>.*?<\/url>/g, (all, u) => (hidden.has(new URL(u).pathname) ? '' : all)),
  );
