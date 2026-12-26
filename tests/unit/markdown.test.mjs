import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { render } from '../../src/lib/markdown.ts';
const T = (slug, o = {}) => [
  slug,
  { slug, ja: '語', kana: 'ご', romaji: slug, displayForm: null, loanword: false, senses: [], ...o },
];
const terms = new Map([
  T('sando', { romaji: 'sandō' }),
  T('torii', { loanword: true }),
  T('ma', { senses: [{ key: 'timing', label: 'T', gloss: 'g', short: 's' }] }),
]);
const R = (md, o = {}) =>
  render(md, {
    terms,
    sources: [{ key: 's1' }, { key: 's2' }],
    images: new Map([
      [
        'fig1',
        {
          src: '/img/a.webp',
          srcset: '/img/a.webp 640w',
          width: 640,
          height: 400,
          alt: 'A "quoted" alt',
          caption: 'Cap',
          credit: 'Cr',
        },
      ],
    ]),
    ...o,
  });
test('UNIT-MD-01 初出だけが補足つきになる', () => {
  const r = R('[[sando]] and [[sando]]');
  assert.equal(r.html.match(/class="term"/g).length, 1);
  assert.deepEqual(r.terms, [{ slug: 'sando', sense: null }]);
});
test('UNIT-MD-02 見出し・引用の中では付けず、次の本文で付ける', () => {
  const r = R('## About [[sando]]\n\n> [[sando]]\n\n[[sando]]');
  assert.equal(r.html.match(/class="term"/g).length, 1);
  assert.match(r.html, /<h2 id="h-about-sando">About <i lang="ja-Latn">sandō<\/i><\/h2>/);
});
test('UNIT-MD-03 意味が違えば別の語として扱う', () => {
  const r = R('[[ma#timing]] [[ma#timing]]');
  assert.equal(r.terms.length, 1);
  assert.match(r.html, /href="#w-ma--timing"/);
});
test('UNIT-MD-04 英語に定着した語は斜体にしない', () =>
  assert.match(R('[[torii]]').html, /data-term="torii">torii<\/a>/));
test('UNIT-MD-05 登録がない語は、ふつうの文字で表示する', () => {
  const r = R('[[no-such-word]] [[gone|the word]]');
  assert.doesNotMatch(r.html, /class="term"/);
  assert.match(r.html, /no such word/);
  assert.match(r.html, /the word/);
});
test('UNIT-MD-06 出典の番号は sources の順', () => {
  const r = R('A.[^s2] B.[^s1] C.[^s2] D.[^s9]');
  assert.match(r.html, /href="#src-s2" id="ref-s2" aria-label="Source 2">2</);
  assert.equal(r.html.match(/id="ref-s2"/g).length, 1);
  assert.doesNotMatch(r.html, /s9/);
});
test('UNIT-MD-07 HTMLは文字として出る', () => {
  const r = R('<script>alert(1)</script>\n\nA <img src=x onerror=alert(1)> b');
  assert.doesNotMatch(r.html, /<script|<img src=x/);
});
test('UNIT-MD-08 危ないリンクは文字だけにする', () => {
  const r = R('[a](javascript:alert(1)) [b](//evil.example) [c](https://example.com/?a=1&b=2)');
  assert.equal(r.html.match(/<a /g).length, 1);
  assert.match(r.html, /href="https:\/\/example.com\/\?a=1&amp;b=2" rel="noopener"/);
});
test('UNIT-MD-09 同じ見出しには番号を足し、記事をまたいで持ち越さない', () => {
  const md = '## Same\n\n## Same';
  const many = [...R('## Main\n\n## Foo\n\n## Foo\n\n## Foo 2').html.matchAll(/id="([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual(many, ['h-main', 'h-foo', 'h-foo-2', 'h-foo-2-2']); // 画面の部品とも、番号つきの見出しとも重ならない
  assert.match(R(md).html, /id="h-same"[\s\S]*id="h-same-2"/);
  assert.match(R(md).html, /id="h-same"[\s\S]*id="h-same-2"/);
});
test('UNIT-MD-10 図は代替文とクレジットを持つ', () => {
  const h = R('![x](asset:fig1)').html;
  assert.match(h, /alt="A &quot;quoted&quot; alt"/);
  assert.match(h, /<figcaption>Cap <span>Cr<\/span>/);
  assert.doesNotMatch(h, /<p><figure/);
});
test('UNIT-MD-11 改行1つでは段落も改行も作らない', () => assert.doesNotMatch(R('a\nb').html, /<br/));
test('UNIT-MD-12 契約のベクトルと、用語の読み取りが一致する', () => {
  const known = new Map([...terms, T('the'), T('x')]);
  for (const v of JSON.parse(fs.readFileSync('contracts/v1/test-vectors/markdown.json')).vectors) {
    if (v.expect.issues.some((i) => /^TERM_/.test(i.code))) continue; // 門が止めるので、サイトには届かない
    const want = [];
    for (const t of v.expect.terms)
      if (!t.inHeading && known.has(t.slug) && !want.includes(`${t.slug}#${t.sense}`))
        want.push(`${t.slug}#${t.sense}`);
    assert.deepEqual(
      render(v.body, { terms: known, sources: [], images: new Map() }).terms.map((t) => `${t.slug}#${t.sense}`),
      want,
      v.name,
    );
  }
});
test('UNIT-MD-13 ない場所へのリンクは文字だけにし、記事へのリンクは行動の記録に使える', () => {
  const paths = new Map([
    ['/articles/ma', 'ma'],
    ['/about', null],
  ]);
  const h = R('[a](/articles/ma) [b](/about#how) [c](/none) [d](#x) [e](https://example.com/)', { paths }).html;
  assert.match(
    h,
    /<a href="\/articles\/ma" data-e="related_click" data-t="ma">a<\/a> <a href="\/about#how">b<\/a> c d /,
  );
  assert.match(h, /<a href="https:\/\/example.com\/" rel="noopener">e<\/a>/);
});
test('UNIT-MD-14 日本語の表記は、決めた書き方で、記事の中の最初の1回だけに添える', () => {
  const text = (md, termStyle) =>
    R(md, { termStyle })
      .html.replace(/<[^>]+>/g, '')
      .trim();
  assert.equal(text('[[sando]], [[sando]]', 'romaji'), 'sandō, sandō');
  assert.equal(text('[[sando]], [[sando]]', 'romaji-kanji'), 'sandō (語), sandō');
  assert.equal(text('[[sando]], [[sando]]', 'kanji-romaji'), '語 (sandō), sandō');
  assert.equal(text('[[sando|the approach]] and [[torii]]', 'romaji-kanji'), 'the approach and torii');
  assert.equal(text('*Sandō* (語) is a path. [[sando]]', 'romaji-kanji'), 'Sandō (語) is a path. sandō'); // 原稿に書いてあれば足さない
  assert.equal(text('漢語 and [[sando]]', 'romaji-kanji'), '漢語 and sandō (語)'); // ほかの語の中の文字は、書いてあることにしない
  assert.equal(text('[[ma#timing]] or [[ma]]', 'romaji-kanji'), 'ma (語) or ma'); // 意味が違っても、文字は1回だけ
});
