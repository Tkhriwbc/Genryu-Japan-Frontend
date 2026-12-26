import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../../functions/e.ts';

let got = [];
const env = { EVENTS: { writeDataPoint: (d) => got.push(d) } };
const go = async (body, headers = {}, e = env) => {
  got = [];
  const r = await onRequestPost({
    request: new Request('https://genryu-japan.com/e', {
      method: 'POST',
      body,
      headers: { origin: 'https://genryu-japan.com', ...headers },
    }),
    env: e,
  });
  assert.equal(r.status, 204);
  return got;
};
const good = { v: 1, e: 'offer_click', p: '/articles/x/', t: 'sample-walk', r: 'search', d: 'mobile' };
const J = JSON.stringify;
test('EVT-01 正しい記録を1件書く', async () =>
  assert.deepEqual((await go(J(good)))[0], {
    indexes: ['offer_click'],
    blobs: ['offer_click', '/articles/x', 'sample-walk', 'search', 'mobile', ''],
    doubles: [1],
  }));
test('EVT-02 知らないイベントは捨てる', async () => assert.equal((await go(J({ ...good, e: 'steal' }))).length, 0));
test('EVT-03 1KBを超える本文は捨てる', async () =>
  assert.equal((await go(J({ ...good, x: 'y'.repeat(2000) }))).length, 0));
test('EVT-04 壊れたJSONでも204', async () => assert.equal((await go('{bad')).length, 0));
test('EVT-05 ほかのサイトからは記録しない', async () =>
  assert.equal((await go(J(good), { origin: 'https://evil.example' })).length, 0));
test('EVT-06 ロボットは数えない', async () =>
  assert.equal((await go(J(good), { 'user-agent': 'Googlebot/2.1' })).length, 0));
test('EVT-07 決めた項目のほかは残さない', async () =>
  assert.ok(!J(await go(J({ ...good, email: 'a@example.com' }))).includes('example.com')));
test('EVT-08 記録先がなくても204', async () => assert.equal((await go(J(good), {}, {})).length, 0));
test('EVT-09 商品ページの行動に、どの記事から来たかを添えられる。決めた形でなければ捨てる', async () => {
  const e = { ...good, e: 'checkout_click', p: '/guides/x', t: 'x' };
  assert.equal((await go(JSON.stringify({ ...e, a: 'why-omotesando' })))[0].blobs[5], 'why-omotesando');
  assert.equal((await go(JSON.stringify(e)))[0].blobs[5], '');
  for (const a of ['<b>', 'x'.repeat(81), 5]) assert.equal((await go(JSON.stringify({ ...e, a }))).length, 0);
});
test('EVT-10 UTF-8バイト数で1KBを超える本文は読み切る前に捨てる', async () => {
  const multi = J({ ...good, x: 'あ'.repeat(350) });
  assert.ok(multi.length < 1024 && Buffer.byteLength(multi, 'utf8') > 1024);
  assert.equal((await go(multi)).length, 0);

  let pulls = 0;
  let canceled = false;
  const stream = new ReadableStream({
    pull(c) {
      pulls++;
      if (pulls <= 20) c.enqueue(new Uint8Array(256).fill(0x61));
      else c.close();
    },
    cancel() {
      canceled = true;
    },
  });
  got = [];
  const r = await onRequestPost({
    request: new Request('https://genryu-japan.com/e', {
      method: 'POST',
      body: stream,
      duplex: 'half',
      headers: { origin: 'https://genryu-japan.com' },
    }),
    env,
  });
  assert.equal(r.status, 204);
  assert.equal(got.length, 0);
  assert.ok(canceled && pulls < 20, `expected early cancel, pulls=${pulls}, canceled=${canceled}`);

  let clPulls = 0;
  const clStream = new ReadableStream(
    {
      pull(c) {
        clPulls++;
        c.enqueue(new Uint8Array(16));
        c.close();
      },
    },
    { highWaterMark: 0 },
  );
  got = [];
  const r2 = await onRequestPost({
    request: new Request('https://genryu-japan.com/e', {
      method: 'POST',
      body: clStream,
      duplex: 'half',
      headers: { origin: 'https://genryu-japan.com', 'content-length': '2048' },
    }),
    env,
  });
  assert.equal(r2.status, 204);
  assert.equal(got.length, 0);
  assert.equal(clPulls, 0);
});
test('EVT-11 イベントごとの公開パス・対象IDを検証し、tの省略を許す', async () => {
  const { t: _omit, ...noT } = { ...good, e: 'article_view', p: '/articles/sample-one' };
  assert.equal((await go(J(noT)))[0].blobs[2], '');
  assert.equal((await go(J({ ...noT, t: null })))[0].blobs[2], '');
  assert.equal(
    (await go(J({ ...good, e: 'term_open', p: '/articles/sample-two-senses', t: 'ma--timing' })))[0].blobs[2],
    'ma--timing',
  );
  for (const ok of [
    { e: 'related_click', p: '/', t: 'sample-one' },
    { e: 'related_click', p: '/index/places', t: 'sample-one' },
    { e: 'related_click', p: '/threads/sample-thread-one', t: 'sample-one' },
    { e: 'term_view', p: '/words', t: 'sando' },
    { e: 'product_click', p: '/guides', t: 'sample-guide' },
  ])
    assert.equal((await go(J({ ...good, ...ok }))).length, 1, J(ok));

  for (const bad of [
    { ...good, p: '/articles/x?foo=1' },
    { ...good, p: '/articles/x#top' },
    { ...good, p: '//articles/x' },
    { ...good, p: '/admin' },
    { ...good, p: '/drafts/12' },
    { ...good, e: 'article_view', p: '/guides/x', t: 'x' },
    { ...good, e: 'checkout_click', p: '/articles/x', t: 'x' },
    { ...good, e: 'offer_click', p: '/', t: 'sample-walk' },
    { ...good, e: 'term_open', p: '/words/sando', t: 'sando' },
    { ...good, t: 'free text with spaces' },
    { ...good, t: 'foo/bar' },
    { ...good, t: 'UpperCase' },
    { ...good, t: '' },
    { ...good, e: 'article_view', p: '/articles/x', t: 'ma--timing' },
    { ...good, e: 'term_open', p: '/articles/x', t: 'a--b--c' },
    { ...good, e: 'article_view', p: '/articles/x', t: 'x', a: 'other-article' },
    { ...good, e: 'checkout_click', p: '/guides/x', t: 'x', a: '--' },
  ])
    assert.equal((await go(J(bad))).length, 0, J(bad));

  // origin なし・cross-site は記録しない
  got = [];
  const noOrigin = await onRequestPost({
    request: new Request('https://genryu-japan.com/e', { method: 'POST', body: J(good) }),
    env,
  });
  assert.equal(noOrigin.status, 204);
  assert.equal(got.length, 0);
  assert.equal((await go(J(good), { 'sec-fetch-site': 'cross-site' })).length, 0);
});
test('EVT-12 同一isolateでの短時間の反復送信を上限で抑える', async () => {
  const burst = J({ ...good, p: '/articles/burst-check', t: 'burst-offer' });
  let accepted = 0;
  for (let i = 0; i < 31; i++) accepted += (await go(burst)).length;
  assert.equal(accepted, 30);
});
