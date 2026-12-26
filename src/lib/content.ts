/**
 * scripts/pull-content.mjs が書いた .content/site.json を読み、画面で使う形にする。
 * ここでは通信しない。項目の意味は契約（contracts/v1/genryu.schema.json）を正とする。
 */
import fs from 'node:fs';
import { CATEGORIES, LEGAL_READY, TERM_STYLE, type CategorySlug, type Format, articleUrl } from './site';
import { render, type TermView, type Rendered } from './markdown';

export interface Image {
  url: string;
  srcset: string;
  og: string;
  alt: string;
  caption: string | null;
  credit: string;
  width: number;
  height: number;
}
export interface Source {
  key: string;
  title: string;
  author: string | null;
  publisher: string | null;
  url: string | null;
  locator: string | null;
  accessedAt: string | null;
  kind: string;
}
/** 確認用サイトだけで使う。どのPRの下書きか。公開中の版は null */
interface From {
  ref: string | null;
}
export interface Term extends TermView, From {
  termKind: string;
  aliases: string[];
  gloss: string;
  short: string;
  body: string | null;
  examples: { ja: string; kana: string | null; romaji: string; en: string; situation: string | null }[];
  related: string[];
  sources: Source[];
  place: { prefecture: string; municipality: string | null; officialUrl: string | null; verifiedAt: string } | null;
  url: string | null;
  updatedAt: string | null;
}
export interface Offer {
  slug: string;
  title: string;
  url: string;
  reason: string;
  affiliate: boolean;
  partner: string | null;
  /** 提携先が用意している、記事を見分けるための項目の名前。なければ null */
  subIdParam: string | null;
}
export interface Product extends From {
  slug: string;
  title: string;
  subtitle: string;
  summary: string;
  body: string;
  contents: string[];
  freeVsPaid: { free: string; paid: string }[];
  cover: Image | null;
  samples: Image[];
  priceUsdCents: number | null;
  provider: string;
  checkoutUrl: string | null;
  status: 'coming-soon' | 'on-sale' | 'paused' | 'ended';
  successor: string | null;
  version: string;
  releasedAt: string | null;
  changelog: { version: string; date: string; note: string }[];
  fileFormat: string;
  pageCount: number | null;
  refundText: string;
  supportEmail: string;
  /** 無料の見本。ファイルが置かれているときだけ */
  sampleUrl: string | null;
  url: string;
}
export interface ThreadRef {
  slug: string;
  title: string;
}
export interface Article extends From {
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  format: Format;
  layer: number;
  category: CategorySlug;
  secondaryCategories: CategorySlug[];
  thread: ThreadRef | null;
  threadOrder: number | null;
  topics: string[];
  places: string[];
  period: string[];
  offers: Offer[];
  product: Product | null;
  related: string[];
  sources: Source[];
  images: Map<string, Image>;
  image: Image | null;
  editorialPick: boolean;
  readingTime: number;
  publishedAt: string;
  updatedAt: string | null;
  updateNote: string | null;
  factCheckedAt: string | null;
  aiUsage: string;
  seoTitle: string | null;
  seoDescription: string | null;
}
export interface Thread extends ThreadRef, From {
  question: string;
  description: string;
  current: boolean;
  order: number;
  articles: Article[];
}

const site = JSON.parse(fs.readFileSync('.content/site.json', 'utf8'));
export const VIEW: 'published' | 'preview' = site.view;
/** 個別ページを作れる種類。ページのファイルがあるかどうかで決まる。まだないページへのリンクは出さず、CMSにも知らせる */
export const FEATURES = new Set<string>([
  ...(Object.keys(import.meta.glob('../pages/words/*.astro')).length ? ['words'] : []),
  ...(Object.keys(import.meta.glob('../pages/guides/*.astro')).length ? ['guides'] : []),
]);
export interface Row {
  kind: string;
  externalId: string;
  locale: string;
  hash: string;
  path: string | null;
  firstPublishedAt: string | null;
  updatedAt: string | null;
  payload: any;
  draft?: boolean;
  ref?: string | null;
}
const NEEDS: Record<string, string> = { term: 'words', product: 'guides' };
export const hasPage = (i: Row) => !!i.path && (!NEEDS[i.kind] || FEATURES.has(NEEDS[i.kind]));
export const SNAPSHOT = {
  hash: site.snapshotHash as string,
  at: site.generatedAt as string,
  items: site.items as Row[],
};

const imagesOf = (p: any) =>
  new Map<string, Image>(
    (p.images ?? []).map((im: any) => {
      const f = site.images[im.asset];
      return [
        im.key,
        {
          url: f.src,
          srcset: f.srcset,
          og: f.og,
          width: f.width,
          height: f.height,
          alt: im.alt,
          caption: im.caption,
          credit: im.credit,
        },
      ];
    }),
  );
const STATIC = JSON.parse(fs.readFileSync('contracts/v1/genryu.schema.json', 'utf8'))['x-static-paths'] as string[];

/** 1つの画面が使ってよい内容の集まり。公開用では、公開中のものがそのまま1つだけある */
function make(rows: Row[]) {
  const of = (kind: string) => rows.filter((i) => i.kind === kind && i.locale === 'en'),
    ref = (i: Row) => i.ref ?? null;
  const terms = new Map<string, Term>(
    of('term').map((i) => [
      i.payload.slug,
      { ...i.payload, url: hasPage(i) ? i.path : null, updatedAt: i.updatedAt, ref: ref(i) },
    ]),
  );
  const partners = new Map<string, any>(of('partner').map((i) => [i.payload.slug, i.payload]));
  /** 表示してよい提携リンクだけを返す。条件は仕様C-9 */
  const offers = new Map<string, Offer>(
    of('offer')
      .filter((i) => {
        const o = i.payload,
          p = o.partner ? partners.get(o.partner) : null;
        return (
          o.status === 'active' &&
          !site.brokenOffers.includes(o.slug) &&
          (o.relationship === 'none' || p?.contract === 'approved')
        );
      })
      .map((i) => [
        i.payload.slug,
        {
          slug: i.payload.slug,
          title: i.payload.title,
          url: i.payload.url,
          reason: i.payload.reason,
          affiliate: i.payload.relationship === 'affiliate',
          partner: i.payload.partner,
          subIdParam: partners.get(i.payload.partner)?.subIdParam ?? null,
        },
      ]),
  );
  const products: Product[] = of('product')
    .filter(hasPage)
    .map((i) => {
      const im = imagesOf(i.payload);
      return {
        ...i.payload,
        // 売主の表示が決まるまでは、販売中と書かれていても「準備中」として出す（site.ts の LEGAL_READY）
        status: i.payload.status === 'on-sale' && !LEGAL_READY ? 'coming-soon' : i.payload.status,
        url: i.path,
        sampleUrl: i.payload.sampleUrl && fs.existsSync(`public${i.payload.sampleUrl}`) ? i.payload.sampleUrl : null,
        cover: im.get('cover') ?? null,
        samples: [...im].filter(([k]) => k.startsWith('sample')).map(([, v]) => v),
        ref: ref(i),
      };
    });
  const productOf = (slug: string | null) =>
    products.find((p) => p.slug === slug && ['on-sale', 'coming-soon'].includes(p.status)) ?? null;
  const threadsRaw: any[] = of('thread')
    .map((i) => ({ ...i.payload, ref: ref(i) }))
    .sort((a: any, b: any) => a.order - b.order);
  const articles: Article[] = of('article')
    .map((i) => {
      const p = i.payload,
        t = threadsRaw.find((x) => x.slug === p.thread),
        images = imagesOf(p);
      return {
        ...p,
        thread: t ? { slug: t.slug, title: t.title } : null,
        offers: p.offers.map((s: string) => offers.get(s)).filter(Boolean),
        product: productOf(p.product),
        images,
        image: images.get('cover') ?? null,
        readingTime: Math.max(1, Math.round(p.body.split(/\s+/).length / 230)),
        publishedAt: i.firstPublishedAt ?? site.generatedAt,
        updatedAt: p.updateNote && i.updatedAt?.slice(0, 10) !== i.firstPublishedAt?.slice(0, 10) ? i.updatedAt : null,
        ref: ref(i),
      };
    })
    .sort((a: Article, b: Article) => b.publishedAt.localeCompare(a.publishedAt) || a.slug.localeCompare(b.slug));
  /** 記事が0本になったThreadも、公開済みのURLを残すためにページは作る。一覧とメニューには出さない */
  const allThreads: Thread[] = threadsRaw.map((t) => ({
    ...t,
    articles: articles.filter((a) => a.thread?.slug === t.slug).sort((a, b) => a.threadOrder! - b.threadOrder!),
  }));
  /** 本文のリンク先として使えるURL。記事なら、行動の記録に使う名前も持つ */
  const paths = new Map<string, string | null>([
    ...STATIC.map((p) => [p, null] as [string, null]),
    ...site.redirects.map((r: any) => [r.from, null] as [string, null]),
    ...rows
      .filter(hasPage)
      .map((i) => [i.path, i.kind === 'article' ? i.payload.slug : null] as [string, string | null]),
  ]);
  const renderBody = (
    md: string,
    o: { sources?: Source[]; images?: Map<string, Image>; notes?: boolean } = {},
  ): Rendered =>
    render(md, {
      terms,
      paths,
      termStyle: TERM_STYLE,
      sources: o.sources ?? [],
      images: new Map([...(o.images ?? [])].map(([k, { url, ...v }]) => [k, { ...v, src: url }])),
      notes: o.notes,
    });
  /** 関連記事。手で決めたもの → 同じThread → 共通の用語 → 同じカテゴリ の順。Essayは、手で決めたときだけ出す */
  const related = (a: Article, n = 3): Article[] => {
    const mine = new Set(renderBody(a.body).terms.map((t) => t.slug));
    const score = (x: Article) =>
      a.related.includes(x.slug)
        ? 100 - a.related.indexOf(x.slug)
        : x.format === 'essay'
          ? 0
          : (x.thread && x.thread.slug === a.thread?.slug ? 8 : 0) +
            Math.min(3, renderBody(x.body).terms.filter((t) => mine.has(t.slug)).length) * 2 +
            (x.category === a.category ? 2 : 0) +
            (x.secondaryCategories.includes(a.category) ? 1 : 0);
    return articles
      .filter((x) => x.slug !== a.slug)
      .map((x) => [score(x), x] as const)
      .filter(([s]) => s > 0)
      .sort(
        (p, q) => q[0] - p[0] || q[1].publishedAt.localeCompare(p[1].publishedAt) || p[1].slug.localeCompare(q[1].slug),
      )
      .slice(0, n)
      .map(([, x]) => x);
  };
  const articlesUsing = (slug: string) => articles.filter((a) => renderBody(a.body).terms.some((t) => t.slug === slug));
  const threads = allThreads.filter((t) => t.articles.length > 0);
  return { terms, products, articles, allThreads, threads, renderBody, related, articlesUsing };
}
export type Contents = ReturnType<typeof make>;

const keyOf = (i: Row) => `${i.kind}:${i.externalId}:${i.locale}`;
/** 項目ごとに1つの版を選ぶ */
const choose = (want: (i: Row) => boolean) => {
  const live = new Map(SNAPSHOT.items.filter((i) => !i.draft).map((i) => [keyOf(i), i]));
  for (const i of SNAPSHOT.items) if (i.draft && want(i)) live.set(keyOf(i), i);
  return [...live.values()];
};
/** 一覧に使う。確認用サイトでは、すべてのPRの下書きが入る（どのPRのものかを画面に書く） */
const ALL = make(choose(() => true));
const views = new Map<string | null, Contents>();
/**
 * 個別ページに使う。公開中の内容と、同じPRの下書きだけで組み立てる。
 * ほかのPRの用語やThreadが混ざった画面を見て、承認してしまわないようにするため。
 */
export function viewOf({ ref }: From): Contents {
  if (VIEW === 'published') return ALL;
  if (!views.has(ref)) views.set(ref, make(choose((i) => i.ref === ref)));
  return views.get(ref)!;
}
/** 下書きを出した、PRの番号か、「公開し直す準備」の実行の番号 */
const numberOf = (ref: string) => /\/(pull|runs)\/(\d+)$/.exec(ref);
/** 確認用サイトで、下書きの出どころを短く書く。例「下書き #12」。「公開し直す準備」で出したものは「下書き 準備 34567」 */
export const draftMark = ({ ref }: From) => {
  const n = ref ? numberOf(ref) : null;
  return ref ? `下書き ${n ? (n[1] === 'pull' ? `#${n[2]}` : `準備 ${n[2]}`) : ''}`.trim() : '';
};
export const DRAFTS = [...new Set(SNAPSHOT.items.filter((i) => i.draft).map((i) => draftMark({ ref: i.ref ?? null })))];

/**
 * 確認用サイトの /drafts/<PRか準備の番号> に出す内容。個別ページのない用語や提携リンクは、ここで読まないと、
 * 読者にどう見えるかが分からないまま承認することになる
 */
export interface DraftPage {
  id: string;
  ref: string;
  rows: Row[];
  /** 記事そのものは変わらないが、この下書きで見え方が変わる、公開中の記事 */
  touched: Article[];
}
export function draftPages(): DraftPage[] {
  if (VIEW === 'published') return [];
  const refs = [...new Set(SNAPSHOT.items.filter((i) => i.draft && i.ref).map((i) => i.ref!))];
  return refs.map((r, n) => {
    const rows = SNAPSHOT.items.filter((i) => i.draft && i.ref === r),
      v = viewOf({ ref: r }),
      slugs = (kind: string) => new Set(rows.filter((i) => i.kind === kind).map((i) => i.payload.slug as string)),
      [terms, offers, partners, threads, products] = ['term', 'offer', 'partner', 'thread', 'product'].map(slugs);
    const raw = new Map(choose((i) => i.ref === r).map((i) => [`${i.kind}:${i.payload.slug}`, i.payload]));
    return {
      id: numberOf(r)?.[2] ?? `other-${n + 1}`,
      ref: r,
      rows,
      touched: v.articles.filter((a) => {
        const p = raw.get(`article:${a.slug}`);
        return (
          a.ref === null &&
          (v.renderBody(a.body).terms.some((t) => terms.has(t.slug)) ||
            (p?.offers ?? []).some((s: string) => offers.has(s) || partners.has(raw.get(`offer:${s}`)?.partner)) ||
            threads.has(p?.thread) ||
            products.has(p?.product))
        );
      }),
    };
  });
}

export const { terms, products, allThreads } = ALL;
const { articles, threads } = ALL;
export const getArticles = async () => articles;
export const getThreads = async () => threads;
export const getCurrentThread = async () => threads.find((t) => t.current) ?? threads[0] ?? null;
export const byFormat = (list: Article[], f: Format) => list.filter((a) => a.format === f);
export const inCategory = (list: Article[], c: CategorySlug) =>
  list.filter((a) => a.category === c || a.secondaryCategories.includes(c));
export const visibleProducts = products.filter((p) => p.status !== 'ended');
/** メニューに出すもの。中身がそろうまで Words と Guides は出さない */
export const NAV = [
  { href: '/articles', label: 'Journal', ja: '記事' },
  { href: '/threads', label: 'Threads', ja: 'スレッド' },
  { href: '/shelves', label: 'Index', ja: '棚から探す' },
  ...(FEATURES.has('words') && terms.size >= 12 ? [{ href: '/words', label: 'Words', ja: 'ことば' }] : []),
  ...(products.some((p) => p.status === 'on-sale') ? [{ href: '/guides', label: 'Guides', ja: '手引き' }] : []),
  { href: '/about', label: 'About', ja: '源流について' },
];
export const dollars = (cents: number | null) => ((cents ?? 0) / 100).toFixed(2);
export const price = (cents: number) => `$${dollars(cents).replace(/\.00$/, '')}`;
export { CATEGORIES, articleUrl };
