/** ビルドの後に、公開してよい出力かを確かめる。1つでも外れたら終了コード1 */
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { loadPublishedManifest } from './manifest.mjs';
const bad = [],
  dist = 'dist',
  walk = (d) =>
    fs
      .readdirSync(d, { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(dist),
  html = files.filter((f) => f.endsWith('.html')),
  has = new Set(files.map((f) => '/' + path.relative(dist, f)));
const m = JSON.parse(fs.readFileSync(`${dist}/build-manifest.json`, 'utf8')),
  redirects = fs
    .readFileSync(`${dist}/_redirects`, 'utf8')
    .split('\n')
    .map((l) => l.trim().split(/\s+/)[0])
    .filter(Boolean);
for (const [k, p] of Object.entries(m.paths ?? {})) if (!has.has(`${p}.html`)) bad.push(`PAGE_MISSING ${k} ${p}`);
const ids = new Map(
  html.map((f) => [f, new Set([...fs.readFileSync(f, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((x) => x[1]))]),
);
for (const f of html) {
  const s = fs.readFileSync(f, 'utf8'),
    name = '/' + path.relative(dist, f);
  // 項目の名前として出ているときだけを問題にする。本文に perspective という語が出るのは正しい
  if (/"(editorial|ownerNote|contractEvidence|perspective|secondaryLayer)":/.test(s)) bad.push(`PRIVATE_FIELD ${name}`);
  const text = s.replace(/<code>[\s\S]*?<\/code>/g, ''); // コードの表記は、そのまま見せるもの
  if (/\[\[[a-z0-9-]+/.test(text) || /\[\^s\d/.test(text)) bad.push(`RAW_SYNTAX ${name}`);
  if (/data-label="[^"]+"/.test(s)) bad.push(`PLACEHOLDER ${name}`);
  const all = [...ids.get(f)],
    dup = [...s.matchAll(/\sid="([^"]+)"/g)].map((x) => x[1]).filter((x, i, a) => a.indexOf(x) !== i);
  if (dup.length) bad.push(`DUPLICATE_ID ${name} ${dup[0]}`);
  for (const [, h] of s.matchAll(/<a\s[^>]*href="([^"]+)"/g)) {
    if (h.startsWith('#')) {
      if (h.length > 1 && !all.includes(decodeURIComponent(h.slice(1)))) bad.push(`BROKEN_ANCHOR ${name} ${h}`);
      continue;
    }
    if (!h.startsWith('/') || h.startsWith('//')) continue;
    const [p, a] = h.split('#'),
      q = p.replace(/\/$/, ''),
      t = has.has(`${q || '/index'}.html`)
        ? path.join(dist, `${q || 'index'}.html`)
        : has.has(q)
          ? path.join(dist, q)
          : null;
    if (!t) {
      if (!redirects.includes(q)) bad.push(`BROKEN_LINK ${name} ${h}`);
    } else if (a && !a.startsWith('from=') && ids.has(t) && !ids.get(t).has(decodeURIComponent(a)))
      console.log(`△ BROKEN_ANCHOR ${name} ${h}（ページの先頭が開く）`); // 相手の見出しを直しただけで、サイト全体を止めない
  }
}
const map = files
  .filter((f) => /sitemap-\d+\.xml$/.test(f))
  .map((f) => fs.readFileSync(f, 'utf8'))
  .join('');
for (const f of html) {
  const u = `/${path.relative(dist, f)}`.replace(/\.html$/, '');
  if (/<meta name="robots" content="noindex"/.test(fs.readFileSync(f, 'utf8')) && map.includes(`${u}</loc>`))
    bad.push(`SITEMAP_NOINDEX ${u}`);
}
const css = files.filter((f) => f.endsWith('.css')).reduce((n, f) => n + gzipSync(fs.readFileSync(f)).length, 0);
if (css > 40 * 1024) bad.push(`CSS_TOO_LARGE ${Math.round(css / 1024)}KB`);
// 後から始まったビルドが先に公開されていたら、古い内容で上書きしない
const env = process.env,
  from =
    env.PREVIOUS_MANIFEST ||
    (env.SITE_URL && !env.CONTENT_FIXTURE
      ? `${env.SITE_URL.replace(/\/$/, '')}/build-manifest.json?t=${Date.now()}`
      : '');
if (m.view === 'published' && env.FIRST_DEPLOY !== 'true' && from) {
  const loaded = await loadPublishedManifest(from);
  if (!loaded.ok) bad.push(`MANIFEST_UNREACHABLE 公開中の版の一覧を再取得・検証できない（${loaded.reason}）`);
  else if (Number.isNaN(Date.parse(m.snapshotAt))) bad.push(`MANIFEST_INVALID このビルドの snapshotAt が不正（${m.snapshotAt}）`);
  else if (Date.parse(loaded.manifest.snapshotAt) > Date.parse(m.snapshotAt))
    bad.push(
      `STALE_BUILD 公開中のサイト（${loaded.manifest.snapshotAt}）のほうが、このビルド（${m.snapshotAt}）より新しい。何もしなくてよい`,
    );
}
console.log(`[verify-dist] ${html.length}ページ CSS ${(css / 1024).toFixed(1)}KB(gzip)`);
if (bad.length) {
  bad.slice(0, 40).forEach((b) => console.error(`× ${b}`));
  process.exit(1);
}
