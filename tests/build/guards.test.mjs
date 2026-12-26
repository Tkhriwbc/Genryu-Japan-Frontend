import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
// STAGE: 作った範囲。m1=記事まで m2=用語まで m3=商品まで（用語なし） full=すべて
const STAGE = process.env.STAGE ?? 'full',
  words = { skip: !['m2', 'full'].includes(STAGE) && '用語の画面がまだない' };
const F = 'tests/fixtures',
  run = (env) => {
    const r = spawnSync('node', ['scripts/pull-content.mjs'], {
      env: { PATH: process.env.PATH, HOME: process.env.HOME, RETRY_MS: '10', ...env },
      encoding: 'utf8',
    });
    return { code: r.status, out: r.stdout + r.stderr };
  };
const prev = { PREVIOUS_MANIFEST: `${F}/manifest.previous.json` },
  stop = (env, why) => {
    const r = run(env);
    assert.notEqual(r.code, 0);
    assert.match(r.out, why);
  };
test('BLD-01 正常な内容は通る', () =>
  assert.equal(run({ CONTENT_FIXTURE: `${F}/snapshot.full.json`, ...prev }).code, 0));
test('BLD-02 記事0件は止める', () =>
  stop({ CONTENT_FIXTURE: `${F}/snapshot.empty.json`, ...prev }, /TOO_FEW_ARTICLES/));
test('BLD-03 記事が理由なく消えたら止める', () =>
  stop({ CONTENT_FIXTURE: `${F}/snapshot.lost-article.json`, ...prev }, /CONTENT_LOST.*sample-two/));
test('BLD-04 公開停止の記録があれば通り、転送を書く', () => {
  assert.equal(run({ CONTENT_FIXTURE: `${F}/snapshot.retired-article.json`, ...prev }).code, 0);
  assert.match(fs.readFileSync('public/_redirects', 'utf8'), /\/articles\/sample-two \/index\/places 301/);
});
test('BLD-05 内容が壊れていたら止める', () =>
  stop({ CONTENT_FIXTURE: `${F}/snapshot.corrupt.json`, ...prev }, /SNAPSHOT_CORRUPT/));
test('BLD-06 CMSに接続できなければ止める', () =>
  stop({ GENRYU_CMS_URL: 'http://127.0.0.1:9', GENRYU_READ_TOKEN: 'x' }, /CMS_UNREACHABLE/));
test('BLD-07 設定がなければ止める', () => stop({}, /CONFIG/));
test('BLD-08 初めての切り替えで、記事が下限より少なければ止める', () =>
  stop({ CONTENT_FIXTURE: `${F}/snapshot.min.json`, FIRST_DEPLOY: 'true', MIN_ARTICLES: '7' }, /TOO_FEW_ARTICLES/));
test('BLD-09 確認用の内容を本番に出さない', () =>
  stop({ CONTENT_FIXTURE: `${F}/snapshot.full.json`, CONTENT_VIEW: 'preview' }, /VIEW_MISMATCH/));
test('BLD-10 前回の記録を取得できなければ止める', () =>
  stop(
    { CONTENT_FIXTURE: `${F}/snapshot.full.json`, PREVIOUS_MANIFEST: 'http://127.0.0.1:9/m.json' },
    /MANIFEST_UNREACHABLE/,
  ));
test('BLD-11 画像の中身が違えば止める', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'a-'));
  fs.cpSync(`${F}/assets`, d, { recursive: true });
  fs.appendFileSync(path.join(d, fs.readdirSync(d)[0]), 'x');
  stop({ CONTENT_FIXTURE: `${F}/snapshot.full.json`, ASSET_DIR: d, ...prev }, /ASSET_CORRUPT/);
});
test('BLD-18 同じURLを別の記事が引き継いでも止まらない', () =>
  assert.equal(run({ CONTENT_FIXTURE: `${F}/snapshot.url-reused.json`, ...prev }).code, 0));
test('BLD-19 前の版の一覧が、ない・形が違うときは止める。初めてのときだけ通る', () => {
  const f = { CONTENT_FIXTURE: `${F}/snapshot.full.json` };
  for (const bad of ['/none', 'package.json'])
    stop({ ...f, PREVIOUS_MANIFEST: bad }, /MANIFEST_UNREACHABLE.*FIRST_DEPLOY/);
  assert.equal(run({ ...f, PREVIOUS_MANIFEST: '/none', FIRST_DEPLOY: 'true' }).code, 0);
});
test('BLD-20 公開の後は、記事を止めて下限を割っても、ビルドは止まらない', () =>
  assert.equal(run({ CONTENT_FIXTURE: `${F}/snapshot.retired-article.json`, MIN_ARTICLES: '99', ...prev }).code, 0));
const build = (f, env = {}) => {
  const r = spawnSync('npm', ['run', 'build'], {
    env: {
      ...process.env,
      CONTENT_FIXTURE: `${F}/${f}.json`,
      FIRST_DEPLOY: 'true',
      SITE_URL: 'https://genryu-japan.com',
      TERM_STYLE: 'romaji-kanji', // オーナーがどの書き方を選んでも、試験の結果は変わらない
      TERM_HOVER: 'true',
      LEGAL_READY: 'true',
      ...env,
    },
    encoding: 'utf8',
  });
  return {
    code: r.status,
    out: r.stdout + r.stderr,
    html: (p) => fs.readFileSync(`dist${p || '/index'}.html`, 'utf8'),
  };
};
test('BLD-31 記事の下限（MIN_ARTICLES）が整数でなければ止める。0件の検査を素通りさせない', () => {
  for (const MIN_ARTICLES of ['5本', 'abc', '1.5', 'Infinity'])
    for (const f of ['snapshot.min', 'snapshot.empty'])
      stop({ CONTENT_FIXTURE: `${F}/${f}.json`, FIRST_DEPLOY: 'true', MIN_ARTICLES }, /CONFIG.*MIN_ARTICLES/);
  assert.equal(run({ CONTENT_FIXTURE: `${F}/snapshot.min.json`, FIRST_DEPLOY: 'true', MIN_ARTICLES: '' }).code, 0);
});
test('BLD-13 記事1本・任意項目なしでも作れる', () => {
  const b = build('snapshot.min');
  assert.equal(b.code, 0, b.out);
  assert.doesNotMatch(b.html(''), /\(Words\)|\(Guides\)/);
});
test('BLD-14 切れた提携リンクは出さず、告知も出さない', words, () => {
  const b = build('snapshot.broken-offer');
  assert.equal(b.code, 0, b.out);
  const h = b.html('/articles/sample-one');
  assert.doesNotMatch(h, /partner\.example\.com|affiliate links near the end/);
  assert.match(h, /official\.example\.org/);
});
test('BLD-15 提携が終わった相手のリンクは出さない', words, () => {
  const b = build('snapshot.partner-ended');
  assert.equal(b.code, 0, b.out);
  assert.doesNotMatch(b.html('/articles/sample-one'), /partner\.example\.com/);
});
test('BLD-16 用語が公開停止になっても、記事はふつうの文字で出る', words, () => {
  const b = build('snapshot.term-retired');
  assert.equal(b.code, 0, b.out);
  const h = b.html('/articles/sample-one');
  assert.match(h, /Sandō/);
  assert.doesNotMatch(h, /w-sando/);
});
test('BLD-17 出力に編集情報・記法・仮置きが残らず、CSSは40KB以下', () => {
  const b = build(`snapshot.${STAGE}`);
  assert.equal(b.code, 0, b.out);
  assert.match(b.out, /verify-dist/);
  // 本文にふつうに出る語やコードで止めない。ない場所へのリンクは文字だけにする
  const h = b.html('/articles/sample-deep-dive');
  assert.match(h, /sociological perspective/);
  assert.match(h, /<code>\[\[sando\]\]<\/code>/);
  assert.match(h, /to a missing piece, to a place on this page/);
  assert.match(h, /<a href="\/articles\/sample-one" data-e="related_click"/);
  // 検索に出さないページは、サイトマップにも載せない
  const map = fs.readFileSync('dist/sitemap-0.xml', 'utf8');
  assert.match(map, /\/articles\/sample-two-senses</);
  assert.doesNotMatch(map, /\/index\/food<|\/404<|\/legal</);
});
test('BLD-21 確認用サイトは、記事がまだ1本もなくても作れる', () => {
  const b = build('snapshot.preview-threads', { CONTENT_VIEW: 'preview' });
  assert.equal(b.code, 0, b.out);
  assert.match(b.html(''), /The Origin/);
});
test('BLD-22 見出しの言葉や、よその見出しへの古いリンクで、サイト全体が止まらない', words, () => {
  const s = JSON.parse(fs.readFileSync(`${F}/snapshot.m2.json`, 'utf8')),
    of = (kind, slug) => s.items.find((i) => i.kind === kind && i.payload.slug === slug).payload;
  of('term', 'ma').body = '## Main\n\nText.\n\n## Timing\n\nText.\n\n## Note\n\nText.';
  of('article', 'sample-two-senses').body += '\n\nSee [the older part](/articles/sample-one#h-gone).';
  const { items, assets, redirects, brokenOffers } = s,
    f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 's-')), 'x.json');
  s.snapshotHash = `sha256:${createHash('sha256').update(JSON.stringify({ items, assets, redirects, brokenOffers })).digest('hex')}`;
  fs.writeFileSync(f, JSON.stringify(s));
  const b = build('-', { CONTENT_FIXTURE: f, ASSET_DIR: `${F}/assets` });
  assert.equal(b.code, 0, b.out);
  assert.match(b.out, /△ BROKEN_ANCHOR \/articles\/sample-two-senses\.html/);
});
/** 見本を書き換えて、整合する1つのスナップショットにする */
const remake = (from, change) => {
  const s = JSON.parse(fs.readFileSync(`${F}/${from}.json`, 'utf8'));
  change(s);
  const { items, assets, redirects, brokenOffers } = s,
    f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 's-')), 'x.json');
  s.snapshotHash = `sha256:${createHash('sha256').update(JSON.stringify({ items, assets, redirects, brokenOffers })).digest('hex')}`;
  fs.writeFileSync(f, JSON.stringify(s));
  return { CONTENT_FIXTURE: f, ASSET_DIR: `${F}/assets` };
};
test('BLD-32 同じURLの停止が2件あっても、転送は後から止めた1件だけを書く', () => {
  const env = remake('snapshot.retired-article', (s) => {
    const r = s.redirects.at(-1);
    s.redirects.push({ ...r, to: '/words', item: 'article:art-second:en', publicationId: 'second' });
  });
  const { from } = JSON.parse(fs.readFileSync(env.CONTENT_FIXTURE, 'utf8')).redirects.at(-1);
  assert.equal(run({ ...env, ...prev }).code, 0); // 消えた記事の「正式に止めた」証拠は、2件とも使う
  assert.deepEqual(
    fs.readFileSync('public/_redirects', 'utf8').split('\n').filter((l) => l.startsWith(`${from} `)),
    [`${from} /words 301`],
  );
});
/** 見本の記事を、全部止めたことにする。sign は、承認された停止の記録があるか */
const emptied = (sign = () => true) => {
  const paths = {},
    env = remake('snapshot.min', (s) => {
      const gone = s.items.filter((i) => i.kind === 'article');
      s.items = s.items.filter((i) => i.kind !== 'article');
      s.assets = [];
      s.redirects = gone.map((i, n) => {
        const item = `article:${i.externalId}:en`;
        paths[item] = i.path;
        return {
          from: i.path,
          to: '/index/places',
          status: 301,
          ...(sign(n) ? { item, publicationId: `00000000-0000-4000-8000-00000000000${n}` } : {}),
        };
      });
      for (const i of s.items) if (i.path) paths[`${i.kind}:${i.externalId}:en`] = i.path;
    });
  const before = (extra = {}) => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'm-')), 'manifest.json');
    const allPaths = { ...paths, ...extra };
    const zero = `sha256:${'0'.repeat(64)}`;
    const m = {
      schemaVersion: '1',
      view: 'published',
      builtAt: '2026-01-01T00:00:00.000Z',
      snapshotAt: '2026-01-01T00:00:00.000Z',
      snapshotHash: zero,
      items: Object.fromEntries(Object.keys(allPaths).map((k) => [k, zero])),
      hashes: [],
    };
    fs.writeFileSync(f, JSON.stringify({ ...m, paths: allPaths }));
    return { PREVIOUS_MANIFEST: f };
  };
  return { env, before };
};
test('BLD-29 最後の1本を正式に止めたら、記事0本のサイトができて、転送が入る。次のビルドも通る', () => {
  const { env, before } = emptied(),
    b = build('-', { ...env, ...before(), FIRST_DEPLOY: '' });
  assert.equal(b.code, 0, b.out);
  const m = JSON.parse(fs.readFileSync('dist/build-manifest.json', 'utf8')),
    line = /^\/articles\/\S+ \/index\/places 301$/m;
  assert.ok(!Object.keys(m.items).some((k) => k.startsWith('article:'))); // CMSは、これを見て「止まった」と確かめる
  assert.match(fs.readFileSync('dist/_redirects', 'utf8'), line);
  assert.ok(fs.existsSync('dist/index/places.html')); // 転送先は、記事が0本でもある
  const next = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'm-')), 'manifest.json');
  fs.copyFileSync('dist/build-manifest.json', next);
  const again = build('-', { ...env, PREVIOUS_MANIFEST: next, FIRST_DEPLOY: '' });
  assert.equal(again.code, 0, again.out);
});
test('BLD-30 承認された停止の記録がない記事の消失は、0本でも1本でも止める', () => {
  const all = emptied(),
    none = emptied(() => false),
    first = { ...all.env, FIRST_DEPLOY: 'true' };
  stop({ ...none.env, ...none.before() }, /TOO_FEW_ARTICLES/); // 転送の行だけがあり、停止の記録がない
  // 1本は正式に止めたが、もう1本は理由なく消えた
  stop({ ...all.env, ...all.before({ 'article:art-other:en': '/articles/other' }) }, /CONTENT_LOST.*\/articles\/other/);
  stop({ ...first, MIN_ARTICLES: '0' }, /TOO_FEW_ARTICLES/); // 初めての切り替えでは、0本を認めない
  const bare = remake('snapshot.retired-article', (s) => {
    for (const r of s.redirects) delete r.publicationId;
  });
  stop({ ...bare, ...prev }, /CONTENT_LOST.*sample-two/);
});
test('BLD-23 新しい内容がもう公開されていたら、古いビルドは止まる', () => {
  const first = build(`snapshot.${STAGE}`);
  assert.equal(first.code, 0, first.out);
  // いま作ったものが公開されていて、その内容が1秒だけ新しい場面と、古い場面
  const m = JSON.parse(fs.readFileSync('dist/build-manifest.json', 'utf8')),
    f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'm-')), 'manifest.json'),
    at = (ms) => {
      fs.writeFileSync(f, JSON.stringify({ ...m, snapshotAt: new Date(Date.parse(m.snapshotAt) + ms).toISOString() }));
      return build(`snapshot.${STAGE}`, { FIRST_DEPLOY: '', PREVIOUS_MANIFEST: f });
    };
  assert.equal(at(-1000).code, 0);
  const late = at(1000);
  assert.notEqual(late.code, 0);
  assert.match(late.out, /STALE_BUILD/);
});
test('BLD-24 確認用の記事は、公開中の内容と、同じPRの下書きだけで作る', words, () => {
  const A = 'https://github.com/x/y/pull/21',
    B = 'https://github.com/x/y/pull/22',
    env = remake(STAGE === 'full' ? 'snapshot.full' : 'snapshot.m2', (s) => {
      s.view = 'preview';
      const of = (kind, slug) => s.items.find((i) => i.kind === kind && i.payload.slug === slug),
        draft = (i, ref, change) =>
          s.items.push({
            ...structuredClone(i),
            draft: true,
            ref,
            payload: { ...structuredClone(i.payload), ...change },
          });
      const sando = of('term', 'sando'),
        art = of('article', 'sample-one');
      draft(sando, B, { short: 'WORDS FROM ANOTHER PULL REQUEST' });
      draft(art, A, { title: 'Title from pull request 21' });
      draft(of('article', 'sample-two-senses'), B, {
        title: 'Title from pull request 22',
        body: `${of('article', 'sample-two-senses').payload.body}\n\nSee [[sando]].`,
      });
    }),
    b = build('-', { ...env, CONTENT_VIEW: 'preview' });
  assert.equal(b.code, 0, b.out);
  const a = b.html('/articles/sample-one'),
    m = b.html('/articles/sample-two-senses');
  assert.match(a, /Title from pull request 21/);
  assert.match(a, /下書き #21/);
  assert.doesNotMatch(a, /WORDS FROM ANOTHER|Title from pull request 22/); // 別のPRの用語も題名も入らない
  assert.match(m, /WORDS FROM ANOTHER PULL REQUEST/); // 同じPRの用語は使う
  assert.doesNotMatch(m, /Title from pull request 21/);
  assert.match(b.html('/articles'), /Title from pull request 21[\s\S]*|#21/); // 一覧には両方が、出どころつきで並ぶ
  assert.ok(['#21', '#22'].every((x) => b.html('/articles').includes(x)));
});
test(
  'BLD-25 まだページのない種類の内容が届いても、サイト全体は止まらない',
  { skip: ['words', 'guides'].some((d) => fs.existsSync(`src/pages/${d}`)) && 'もうページがある' },
  () => {
    const b = build('snapshot.full');
    assert.equal(b.code, 0, b.out);
    const m = JSON.parse(fs.readFileSync('dist/build-manifest.json', 'utf8'));
    assert.deepEqual(m.features, []);
    assert.ok(!Object.values(m.paths).some((p) => /^\/(words|guides)\//.test(p)));
    assert.ok(!Object.keys(m.items).some((k) => k.startsWith('product:') || k === 'term:term-sando:en')); // CMSに「反映済み」と思わせない
    assert.doesNotMatch(b.html('/articles/sample-one'), /href="\/(words|guides)/);
  },
);
test(
  'BLD-26 無料の見本は、ファイルが置いてあるときだけリンクを出す',
  { skip: !['m3', 'full'].includes(STAGE) && '商品の画面がまだない' },
  () => {
    const env = remake(STAGE === 'full' ? 'snapshot.full' : 'snapshot.m3', (s) => {
        s.items.find((i) => i.kind === 'product' && i.payload.slug === 'sample-guide-soon').payload.sampleUrl =
          '/files/test-sample.pdf';
      }),
      f = 'public/files/test-sample.pdf',
      page = () => {
        const b = build('-', env);
        assert.equal(b.code, 0, b.out);
        return b.html('/guides/sample-guide-soon');
      };
    assert.doesNotMatch(page(), /test-sample/); // ファイルがなくても、サイト全体は止まらない
    fs.mkdirSync('public/files', { recursive: true });
    fs.writeFileSync(f, '%PDF-1.4\n');
    try {
      assert.match(page(), /href="\/files\/test-sample\.pdf"[^>]*data-e="sample_click"/);
    } finally {
      fs.rmSync(f);
      if (!fs.readdirSync('public/files').length) fs.rmdirSync('public/files');
    }
  },
);
/** 用語と提携リンクだけを下書きに出して、確認用サイトの /drafts/<番号> を読む */
const readDrafts = (ref, id, mark) => {
  const env = remake(STAGE === 'full' ? 'snapshot.full' : 'snapshot.m2', (s) => {
      s.view = 'preview';
      const draft = (kind, slug, change) => {
        const i = s.items.find((x) => x.kind === kind && x.payload.slug === slug);
        s.items.push({
          ...structuredClone(i),
          draft: true,
          ref,
          payload: { ...structuredClone(i.payload), ...change },
        });
      };
      draft('term', 'sando', { short: 'A NEW SHORT NOTE' });
      const o = s.items.find((x) => x.kind === 'article' && x.payload.slug === 'sample-one').payload.offers[0];
      draft('offer', o, { reason: 'A NEW REASON TO GO' });
    }),
    b = build('-', { ...env, CONTENT_VIEW: 'preview' });
  assert.equal(b.code, 0, b.out);
  const list = b.html(`/drafts/${id}`);
  for (const x of [/A NEW SHORT NOTE/, /A NEW REASON TO GO/, new RegExp(`href="/drafts/${id}/sample-one"`), mark])
    assert.match(list, x);
  assert.match(b.html(`/drafts/${id}/sample-one`), /A NEW SHORT NOTE[\s\S]*A NEW REASON TO GO/);
  assert.doesNotMatch(b.html('/articles/sample-one'), /A NEW/); // 公開中の記事のページは、公開中のまま
};
test('BLD-27 用語や提携リンクだけのPRでも、変わる文と、見え方の変わる記事を、確認用サイトで読める', words, () => {
  readDrafts('https://github.com/x/y/pull/31', '31', /下書き #31/);
  assert.equal(build(`snapshot.${STAGE}`).code, 0);
  assert.ok(!fs.existsSync('dist/drafts')); // 公開サイトには作らない
});
test('BLD-33 「公開し直す準備」で出したものも、準備の番号のページで、同じように読める', words, () =>
  readDrafts('https://github.com/x/y/actions/runs/987', '987', /下書き 準備 987/));
test(
  'BLD-28 売主の表示が決まるまで、販売中の商品があっても、購入ボタンも表示のページも出さない',
  { skip: !['m3', 'full'].includes(STAGE) && '商品の画面がまだない' },
  () => {
    const from = `snapshot.${STAGE}`,
      a = build(from, { LEGAL_READY: '' });
    assert.equal(a.code, 0, a.out);
    assert.ok(!fs.existsSync('dist/legal.html'));
    assert.match(a.html('/guides/sample-guide'), /In preparation/);
    assert.doesNotMatch(a.html('/guides/sample-guide') + a.html(''), /<a[^>]*data-e="checkout_click"|href="\/legal"/);
    const b = build(from);
    assert.equal(b.code, 0, b.out);
    assert.match(b.html('/guides/sample-guide'), /<a[^>]*data-e="checkout_click"[\s\S]*href="\/legal"/);
    assert.ok(fs.existsSync('dist/legal.html'));
    // 準備中の商品には、買った後の案内を出さない
    assert.doesNotMatch(b.html('/guides/sample-guide-soon'), /After you buy|href="\/legal" *>Legal notice<\/a><\/p>/);
  },
);
test('BLD-34 前の版の一覧が契約に合わない・公開済み記事のパスを照合できないときは止める', () => {
  const valid = JSON.parse(fs.readFileSync(`${F}/manifest.previous.json`, 'utf8'));
  const write = (v) => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'm-')), 'manifest.json');
    fs.writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v));
    return f;
  };
  const lost = { CONTENT_FIXTURE: `${F}/snapshot.lost-article.json` };
  for (const bad of [
    { ...valid, paths: [] },
    { ...valid, paths: {} },
    { ...valid, paths: { ...valid.paths, 'article:art-sample-two:en': 'articles/sample-two' } },
    { view: 'published', paths: valid.paths },
    '{broken-json',
  ])
    stop({ ...lost, PREVIOUS_MANIFEST: write(bad) }, /MANIFEST_UNREACHABLE/);
});
test('BLD-35 ビルド末尾の前の版の一覧の再取得に失敗・形が違うときは止める', async () => {
  const b = build('snapshot.min');
  assert.equal(b.code, 0, b.out);
  const m = JSON.parse(fs.readFileSync('dist/build-manifest.json', 'utf8'));
  let res = { status: 503, body: 'unavailable' };
  const srv = http.createServer((_, r) => {
    r.writeHead(res.status, { 'content-type': 'application/json' });
    r.end(res.body);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${srv.address().port}/build-manifest.json`;
  const verify = () =>
    new Promise((resolve) => {
      const p = spawn('node', ['scripts/verify-dist.mjs'], {
        env: { PATH: process.env.PATH, HOME: process.env.HOME, RETRY_MS: '10', PREVIOUS_MANIFEST: url },
      });
      let out = '';
      p.stdout.on('data', (c) => (out += c));
      p.stderr.on('data', (c) => (out += c));
      p.on('close', (code) => resolve({ code, out }));
    });
  try {
    for (const bad of [
      { status: 503, body: 'unavailable' },
      { status: 200, body: '{not-json' },
      { status: 200, body: JSON.stringify({ ...m, paths: [] }) },
      { status: 200, body: JSON.stringify({ view: 'published', snapshotAt: m.snapshotAt }) },
    ]) {
      res = bad;
      const r = await verify();
      assert.notEqual(r.code, 0, r.out);
      assert.match(r.out, /MANIFEST_UNREACHABLE/);
    }
    res = {
      status: 200,
      body: JSON.stringify({ ...m, snapshotAt: new Date(Date.parse(m.snapshotAt) - 1000).toISOString() }),
    };
    assert.equal((await verify()).code, 0);
    res = {
      status: 200,
      body: JSON.stringify({ ...m, snapshotAt: new Date(Date.parse(m.snapshotAt) + 1000).toISOString() }),
    };
    const stale = await verify();
    assert.notEqual(stale.code, 0);
    assert.match(stale.out, /STALE_BUILD/);
  } finally {
    srv.close();
  }
});
test('BLD-36 READMEのM1試験の実行例にSTAGE=m1がある', () => {
  const readme = fs.readFileSync('README.md', 'utf8');
  assert.match(readme, /STAGE=m1\s+npm test/);
});
