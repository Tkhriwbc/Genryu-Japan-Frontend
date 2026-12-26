/** 行動の記録。Cookieも端末への保存も使わない。失敗しても画面の操作を妨げない。項目は契約の ClientEvent */
const q = new URLSearchParams(location.search),
  ref = document.referrer;
const from = (): string => {
  const m = q.get('utm_medium');
  if (m === 'email') return 'email';
  if (m === 'social') return 'social';
  if (!ref) return 'direct';
  const h = new URL(ref).hostname;
  if (h === location.hostname) return 'internal';
  if (/(^|\.)(google|bing|duckduckgo|yahoo|ecosia|baidu|naver)\./.test(h)) return 'search';
  if (/(^|\.)(pinterest|instagram|facebook|reddit|x|t|twitter|threads|youtube|tiktok|bsky)\.(com|co|net|app)$/.test(h))
    return 'social';
  return 'referral';
};
/** 商品ページで、どの記事の案内から来たか。URLの末尾（#from=…）だけで受け渡し、端末には残さない */
const article = /^#from=([a-z0-9-]{1,80})$/.exec(location.hash)?.[1] ?? null;
if (article)
  document.querySelectorAll<HTMLAnchorElement>('a[data-e="checkout_click"]').forEach((a) => {
    const u = new URL(a.href);
    u.searchParams.set('utm_source', 'genryu-japan');
    u.searchParams.set('utm_medium', 'article');
    u.searchParams.set('utm_campaign', article);
    a.href = u.toString();
  });
const sent = new Set<string>();
function send(e: string, t: string | null = null) {
  const key = `${e}|${t}`;
  if (sent.has(key)) return;
  sent.add(key);
  const body = JSON.stringify({
    v: 1,
    e,
    p: location.pathname.slice(0, 200),
    t,
    r: from(),
    d: matchMedia('(max-width: 767px)').matches ? 'mobile' : 'desktop',
    ...(article ? { a: article } : {}),
  });
  try {
    if (!navigator.sendBeacon?.('/e', body))
      void fetch('/e', { method: 'POST', body, keepalive: true }).catch(() => {});
  } catch {}
}
if (location.hostname === 'genryu-japan.com') {
  const page = document.querySelector<HTMLElement>('[data-article], [data-product]');
  if (page?.dataset.article) send('article_view', page.dataset.article);
  if (page?.dataset.product) send('product_view', page.dataset.product);
  document.addEventListener(
    'click',
    (ev) => {
      const a = (ev.target as Element).closest<HTMLElement>('[data-e]');
      if (a) send(a.dataset.e!, a.dataset.t ?? null);
    },
    { capture: true },
  );
  document.addEventListener('genryu:event', (ev) => {
    const d = (ev as CustomEvent).detail;
    send(d.e, d.t);
  });
  const io = new IntersectionObserver(
    (list) =>
      list.forEach((x) => {
        if (x.isIntersecting) {
          const d = (x.target as HTMLElement).dataset;
          send(d.view!, d.t ?? null);
          io.unobserve(x.target);
        }
      }),
    { threshold: 0.5 },
  );
  document.querySelectorAll('[data-view]').forEach((x) => io.observe(x));
}
