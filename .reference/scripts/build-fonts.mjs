/** 欧文はそのまま、和文は実際に使う文字だけに縮めて public/fonts に置く。pull-content.mjs の後に動かす */
import fs from 'node:fs';
import path from 'node:path';
import subsetFont from 'subset-font';
const F = 'node_modules/@fontsource',
  out = 'public/fonts';
fs.mkdirSync(out, { recursive: true });
const walk = (d) =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const text = [
  fs.readFileSync('.content/site.json', 'utf8'),
  ...walk('src')
    .filter((f) => /\.(astro|ts)$/.test(f))
    .map((f) => fs.readFileSync(f, 'utf8')),
].join('');
const chars = [...new Set(text.normalize('NFC'))]
  .filter((c) => /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(c))
  .sort()
  .join('');
for (const w of [400, 600, 900])
  fs.writeFileSync(
    `${out}/zom-${w}.woff2`,
    await subsetFont(fs.readFileSync(`${F}/zen-old-mincho/files/zen-old-mincho-japanese-${w}-normal.woff2`), chars, {
      targetFormat: 'woff2',
    }),
  );
for (const [n, f] of [
  ['400', 'latin-400-normal'],
  ['400i', 'latin-400-italic'],
  ['600', 'latin-600-normal'],
  ['400-ext', 'latin-ext-400-normal'],
  ['400i-ext', 'latin-ext-400-italic'],
])
  fs.copyFileSync(`${F}/eb-garamond/files/eb-garamond-${f}.woff2`, `${out}/ebg-${n}.woff2`);
console.log(
  `[build-fonts] 和文 ${[...chars].length}字`,
  fs
    .readdirSync(out)
    .map((f) => `${f} ${Math.round(fs.statSync(`${out}/${f}`).size / 1024)}KB`)
    .join(' '),
);
