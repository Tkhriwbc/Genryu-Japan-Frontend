/**
 * POST /e  行動の記録を Workers Analytics Engine に1件書く。いつも204を返す。
 * IP、User-Agent、番号などは読まず、残さない。束ねる名前（binding）は EVENTS。
 */
const EVENTS = [
  'article_view',
  'related_click',
  'term_open',
  'term_view',
  'offer_view',
  'offer_click',
  'product_click',
  'product_view',
  'checkout_click',
  'sample_click',
];
const FROM = ['search', 'social', 'referral', 'internal', 'direct', 'email'],
  DEVICE = ['mobile', 'desktop'];
const text = (x: unknown, n: number) => (typeof x === 'string' && x.length <= n ? x : null);
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse/i;

export const onRequestPost = async ({
  request,
  env,
}: {
  request: Request;
  env: { EVENTS?: { writeDataPoint(d: unknown): void } };
}) => {
  const done = new Response(null, { status: 204 });
  try {
    const origin = request.headers.get('origin');
    if (origin && new URL(origin).host !== new URL(request.url).host) return done;
    if (BOT.test(request.headers.get('user-agent') ?? '')) return done; // 判定に使うだけで、残さない
    const raw = await request.text();
    if (raw.length > 1024) return done;
    const b = JSON.parse(raw),
      p = text(b.p, 200),
      t = b.t === null ? '' : text(b.t, 120),
      a = b.a === undefined || b.a === null ? '' : text(b.a, 80);
    if (
      b.v !== 1 ||
      !EVENTS.includes(b.e) ||
      !p?.startsWith('/') ||
      t === null ||
      a === null ||
      !/^[a-z0-9-]*$/.test(a) ||
      !FROM.includes(b.r) ||
      !DEVICE.includes(b.d)
    )
      return done;
    env.EVENTS?.writeDataPoint({
      indexes: [b.e],
      blobs: [b.e, p.replace(/\/+$/, '') || '/', t, b.r, b.d, a],
      doubles: [1],
    });
  } catch {
    /* 記録の失敗は、読む人に影響させない */
  }
  return done;
};
