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
] as const;
type EventName = (typeof EVENTS)[number];

const EVENT_SET = new Set<string>(EVENTS);
const FROM = new Set(['search', 'social', 'referral', 'internal', 'direct', 'email']);
const DEVICE = new Set(['mobile', 'desktop']);
const CATEGORIES = new Set(['places', 'everyday-life', 'culture', 'language', 'food', 'arts', 'society']);
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse/i;

const MAX_BYTES = 1024;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BAD_PATH_RE = /[?#\\\s\x00-\x1f\x7f]|\/\//;

const isSlug = (x: unknown): x is string =>
  typeof x === 'string' && x.length >= 1 && x.length <= 80 && SLUG_RE.test(x);

const isTermTarget = (x: unknown): x is string => {
  if (typeof x !== 'string' || x.length === 0 || x.length > 120) return false;
  const parts = x.split('--');
  return (parts.length === 1 || parts.length === 2) && parts.every(isSlug);
};

const isArticlePath = (p: string) => {
  const m = /^\/(?:articles|field-notes|objects)\/([^/]+)$/.exec(p);
  return !!m && isSlug(m[1]);
};
const isGuidePath = (p: string) => {
  const m = /^\/guides\/([^/]+)$/.exec(p);
  return !!m && isSlug(m[1]);
};
const isWordPath = (p: string) => {
  const m = /^\/words\/([^/]+)$/.exec(p);
  return !!m && isSlug(m[1]);
};
const isThreadPath = (p: string) => {
  const m = /^\/threads\/([^/]+)$/.exec(p);
  return !!m && isSlug(m[1]);
};
const isCategoryPath = (p: string) => {
  const m = /^\/index\/([^/]+)$/.exec(p);
  return !!m && CATEGORIES.has(m[1]);
};

function normalizePath(x: unknown): string | null {
  if (typeof x !== 'string' || x.length === 0 || x.length > 200 || !x.startsWith('/') || BAD_PATH_RE.test(x)) {
    return null;
  }
  return x.length > 1 && x.endsWith('/') ? x.slice(0, -1) : x;
}

function isAllowedPath(e: EventName, p: string): boolean {
  switch (e) {
    case 'article_view':
    case 'term_open':
    case 'offer_view':
    case 'offer_click':
      return isArticlePath(p);
    case 'term_view':
      return isArticlePath(p) || p === '/words' || isWordPath(p);
    case 'product_click':
      return p === '/' || isArticlePath(p) || p === '/guides';
    case 'product_view':
    case 'checkout_click':
    case 'sample_click':
      return isGuidePath(p);
    case 'related_click':
      return (
        p === '/' ||
        p === '/articles' ||
        p === '/field-notes' ||
        p === '/objects' ||
        p === '/threads' ||
        isArticlePath(p) ||
        isThreadPath(p) ||
        isCategoryPath(p) ||
        isWordPath(p) ||
        isGuidePath(p)
      );
  }
}

function validateTarget(e: EventName, x: unknown): string | null {
  if (x === undefined || x === null) return '';
  if (e === 'term_open') return isTermTarget(x) ? x : null;
  return isSlug(x) ? x : null;
}

function validateFromArticle(p: string, x: unknown): string | null {
  if (x === undefined || x === null) return '';
  return isGuidePath(p) && isSlug(x) ? x : null;
}

async function readBody(request: Request, maxBytes: number): Promise<string | null> {
  const cl = request.headers.get('content-length');
  if (cl !== null) {
    const trimmed = cl.trim();
    if (!/^\d+$/.test(trimmed) || Number(trimmed) > maxBytes) return null;
  }
  const body = request.body;
  if (!body) return null;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(buf);
}

// 同一 isolate 内の短時間の反復送信だけを抑える（IP や利用者識別子は扱わない）
const WINDOW_MS = 10_000;
const MAX_PER_WINDOW = 120;
const MAX_SAME_PER_WINDOW = 30;
const MAX_TRACKED_KEYS = 256;

let windowStart = 0;
let windowCount = 0;
const keyCounts = new Map<string, number>();

function allowRate(key: string, now = Date.now()): boolean {
  if (now - windowStart >= WINDOW_MS) {
    windowStart = now;
    windowCount = 0;
    keyCounts.clear();
  }
  if (windowCount >= MAX_PER_WINDOW) return false;
  const n = keyCounts.get(key) ?? 0;
  if (n >= MAX_SAME_PER_WINDOW) return false;
  windowCount += 1;
  if (keyCounts.has(key) || keyCounts.size < MAX_TRACKED_KEYS) keyCounts.set(key, n + 1);
  return true;
}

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
    if (!origin || new URL(origin).origin !== new URL(request.url).origin) return done;
    const fetchSite = request.headers.get('sec-fetch-site');
    if (fetchSite && fetchSite !== 'same-origin') return done;
    if (BOT.test(request.headers.get('user-agent') ?? '')) return done; // 判定に使うだけで、残さない
    const raw = await readBody(request, MAX_BYTES);
    if (raw === null) return done;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return done;
    const b = parsed as Record<string, unknown>;
    if (
      b.v !== 1 ||
      typeof b.e !== 'string' ||
      !EVENT_SET.has(b.e) ||
      typeof b.r !== 'string' ||
      !FROM.has(b.r) ||
      typeof b.d !== 'string' ||
      !DEVICE.has(b.d)
    )
      return done;
    const e = b.e as EventName;
    const p = normalizePath(b.p);
    if (p === null || !isAllowedPath(e, p)) return done;
    const t = validateTarget(e, b.t);
    const a = validateFromArticle(p, b.a);
    if (t === null || a === null) return done;
    if (!allowRate(`${e}|${p}|${t}|${b.r}|${b.d}|${a}`)) return done;
    env.EVENTS?.writeDataPoint({
      indexes: [e],
      blobs: [e, p, t, b.r, b.d, a],
      doubles: [1],
    });
  } catch {
    /* 記録の失敗は、読む人に影響させない */
  }
  return done;
};
