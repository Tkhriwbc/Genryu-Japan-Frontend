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
