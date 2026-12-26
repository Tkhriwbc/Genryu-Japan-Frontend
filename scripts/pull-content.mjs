/**
 * ビルドの前に、CMSからスナップショットと画像を取り込み、公開してよい状態かを確かめる。
 * 1つでも条件を満たさなければ終了コード1で止まる。前に公開した版はそのまま残る。
 *
 * CONTENT_FIXTURE      指定すると、CMSへ接続せずこのJSONを使う（試験用）
 * CONTENT_VIEW         published（既定） / preview
 * GENRYU_CMS_URL, GENRYU_READ_TOKEN   CONTENT_FIXTURE を使わないときは必須
 * PREVIOUS_MANIFEST    直前に公開した build-manifest.json のURLかファイル。既定は SITE_URL/build-manifest.json
 * FIRST_DEPLOY         true のときだけ、前の版の一覧がなくても進む。初めての切り替えと、手動の復旧でだけ使い、済んだら消す
 *                      記事が0本でも進むのは、前の版にあった記事の全部に、CMSの承認された停止の記録があるときだけ
 * MIN_ARTICLES         FIRST_DEPLOY のときの記事数の下限。ふだんは、前の版から減った分を1本ずつ確かめるので使わない
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const env = process.env,
  view = env.CONTENT_VIEW || 'published';
const die = (code, msg) => {
  console.error(`[pull-content] ${code}: ${msg}`);
  process.exit(1);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, token) {
  let last = '';
  for (let n = 0; n < 4; n++) {
    if (n) await sleep(Number(env.RETRY_MS ?? 2000) * 2 ** (n - 1));
    try {
      const r = await fetch(url, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(20_000),
      });
      if (r.ok || r.status === 404) return r;
      last = `HTTP ${r.status}`;
      if (r.status === 401 || r.status === 403) break;
    } catch (e) {
      last = e.message;
    }
  }
  throw new Error(last);
}
const base = env.GENRYU_CMS_URL?.replace(/\/$/, '') + '/api/genryu/v1';

// 1. スナップショット
let snap;
if (env.CONTENT_FIXTURE) snap = JSON.parse(fs.readFileSync(env.CONTENT_FIXTURE, 'utf8'));
else {
  if (!env.GENRYU_CMS_URL || !env.GENRYU_READ_TOKEN) die('CONFIG', 'GENRYU_CMS_URL と GENRYU_READ_TOKEN が必要');
  const r = await get(`${base}/${view === 'preview' ? 'preview' : 'site'}-snapshot`, env.GENRYU_READ_TOKEN).catch((e) =>
    die('CMS_UNREACHABLE', e.message),
  );
  if (r.status === 404) die('CMS_UNREACHABLE', 'スナップショットのAPIがない');
  snap = await r.json().catch(() => die('CMS_INVALID', 'JSONとして読めない'));
}
if (snap.schemaVersion !== '1') die('SCHEMA_VERSION', `対応していない版: ${snap.schemaVersion}`);
if (snap.view !== view) die('VIEW_MISMATCH', `${view} を求めたが ${snap.view} が返った`);
const { items, assets, redirects, brokenOffers } = snap;
const hash = `sha256:${createHash('sha256').update(JSON.stringify({ items, assets, redirects, brokenOffers })).digest('hex')}`;
if (hash !== snap.snapshotHash) die('SNAPSHOT_CORRUPT', '内容とハッシュが一致しない');

// 2. 記事が減っていないか
const articles = items.filter((i) => i.kind === 'article');
const first = env.FIRST_DEPLOY === 'true',
  // 確認用は、Threadや用語だけを先に出すことがあるので、0本でもよい
  floor = view === 'preview' ? 0 : first ? Math.max(1, Number(env.MIN_ARTICLES || 1)) : 1;
// 数字でない下限は NaN になり、どの本数と比べても「足りている」ことになってしまう
if (!Number.isInteger(floor)) die('CONFIG', `MIN_ARTICLES は整数で書く: ${env.MIN_ARTICLES}`);
// 承認された停止の記録がある項目。転送の行だけでは「正式に止めた」とみなさない
const retired = new Set(redirects.filter((r) => r.item && r.publicationId).map((r) => r.item));
// 最後の1本を止めたときは、0本が正しい。何も記録のない0本（CMSの故障や、空のDB）とは、停止の記録で見分ける
const emptied = !first && !articles.length && [...retired].some((k) => k.startsWith('article:'));
if (articles.length < floor && !emptied)
  die('TOO_FEW_ARTICLES', `記事が ${articles.length} 本しかない（下限 ${floor}）。承認された停止の記録もない`);
for (const x of snap.excluded ?? []) console.log(`[pull-content] 出せない下書き: ${x.item} ${x.reason}`);
if (view === 'published' && !first) {
  const from = env.PREVIOUS_MANIFEST || (env.SITE_URL ? `${env.SITE_URL.replace(/\/$/, '')}/build-manifest.json` : '');
  const hint = '初めて切り替えるときだけ FIRST_DEPLOY=true にする';
  let prev = null;
  if (/^https?:/.test(from)) {
    const r = await get(from).catch((e) => die('MANIFEST_UNREACHABLE', `前の版の一覧に接続できない: ${e.message}`));
    prev = r.ok ? await r.json().catch(() => null) : null;
  } else if (from && fs.existsSync(from)) prev = JSON.parse(fs.readFileSync(from, 'utf8'));
  if (prev?.view !== 'published' || !prev.paths) die('MANIFEST_UNREACHABLE', `前の版の一覧が読めない。${hint}`);
  const now = new Set(items.map((i) => `${i.kind}:${i.externalId}:${i.locale}`)),
    alive = new Set(items.map((i) => i.path)); // 別の項目が同じURLを引き継いだ
  const lost = Object.entries(prev.paths).filter(([k, p]) => !now.has(k) && !retired.has(k) && !alive.has(p));
  if (lost.length) die('CONTENT_LOST', `公開停止の記録がないのに消えた: ${lost.map(([, p]) => p).join(', ')}`);
}

// 3. 画像。元の内容を確かめてから、表示用の大きさに変える
const out = 'public/img',
  orig = env.ASSET_DIR ?? '';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const known = new Map(assets.map((a) => [a.id, a])),
  images = {};
for (const i of items)
  for (const im of i.payload.images ?? [])
    if (!known.has(im.asset)) die('ASSET_MISSING', `${i.externalId} の画像 ${im.key} が一覧にない`);
for (const a of assets) {
  let buf;
  if (env.CONTENT_FIXTURE)
    buf = fs.readFileSync(path.join(orig || path.join(path.dirname(env.CONTENT_FIXTURE), 'assets'), a.id.slice(7)));
  else {
    const r = await get(`${base}/site-assets/${a.id}`, env.GENRYU_READ_TOKEN).catch((e) =>
      die('ASSET_UNREACHABLE', `${a.id.slice(7, 19)} ${e.message}`),
    );
    if (!r.ok) die('ASSET_UNREACHABLE', `${a.id.slice(7, 19)} HTTP ${r.status}`);
    buf = Buffer.from(await r.arrayBuffer());
  }
  if (`sha256:${createHash('sha256').update(buf).digest('hex')}` !== a.id) die('ASSET_CORRUPT', a.id.slice(7, 19));
  const name = a.id.slice(7, 19),
    widths = [640, 1280, 1920].filter((w, n) => n === 0 || w <= a.width * 1.2),
    srcset = [];
  for (const w of widths) {
    const f = `${name}-${w}.webp`;
    await sharp(buf)
      .rotate()
      .resize({ width: w, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(`${out}/${f}`);
    srcset.push(`/img/${f} ${Math.min(w, a.width)}w`);
  }
  await sharp(buf).rotate().resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 80 }).toFile(`${out}/${name}-og.jpg`);
  images[a.id] = {
    src: srcset.at(-1).split(' ')[0],
    srcset: srcset.join(', '),
    og: `/img/${name}-og.jpg`,
    width: a.width,
    height: a.height,
  };
}
fs.mkdirSync('.content', { recursive: true });
fs.writeFileSync('.content/site.json', JSON.stringify({ ...snap, images }));

// 4. 転送。手で書いた固定分の後ろに、公開停止の分を足す。同じURLが2つあれば、後から止めたほう（並びの最後）だけを書く
const last = [...new Map(redirects.map((r) => [r.from, r])).values()];
const fixed = fs.readFileSync('src/redirects.txt', 'utf8').trimEnd();
fs.writeFileSync(
  'public/_redirects',
  `${fixed}\n${last.map((r) => `${r.from} ${r.to} ${r.status}`).join('\n')}\n`,
);
console.log(
  `[pull-content] ${view}: 記事${articles.length} 用語${items.filter((i) => i.kind === 'term').length} 画像${assets.length} 転送${last.length}`,
);
