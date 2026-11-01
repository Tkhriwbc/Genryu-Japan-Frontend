/**
 * Strapi からビルド時に全データを取得し、ページ側で使う形に正規化する。
 *
 * 方針
 * - 取得に失敗したらビルドを止める（記事が抜けたまま公開されるのを防ぐ）
 * - 記事は一度だけまとめて取得し、トップ・一覧・Thread・Index はメモリ上で組み立てる
 * - Layer はページの並び・導線の制御にだけ使い、画面には表示しない
 *
 * 環境変数
 * - PUBLIC_STRAPI_URL   必須。例: https://genryu-japan-cms-production.up.railway.app
 * - STRAPI_TOKEN        任意。Public 権限で読めない時の読み取り用トークン（ビルド時のみ使用）
 * - ALLOW_EMPTY_CONTENT 任意。"true" なら Strapi 未設定でも空のサイトとしてビルド（デザイン確認用）
 */
import { CATEGORIES, type CategorySlug, type Format, FORMATS } from './site';

const env = (key: string): string => String(import.meta.env[key] ?? process.env[key] ?? '');
const STRAPI_URL = env('PUBLIC_STRAPI_URL').replace(/\/$/, '');
const STRAPI_TOKEN = env('STRAPI_TOKEN');
const ALLOW_EMPTY = env('ALLOW_EMPTY_CONTENT') === 'true';
const LOCALE = 'en';

export interface Image {
  url: string;
  alt: string;
  width?: number;
  height?: number;
}

export interface CommerceLink {
  label: string;
  url: string;
  note?: string;
}

export interface ThreadRef {
  slug: string;
  title: string;
}

export interface Article {
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  format: Format;
  layer: number;
  category: CategorySlug | null;
  secondaryCategories: CategorySlug[];
  thread: ThreadRef | null;
  threadOrder: number | null;
  topics: string[];
  places: string[];
  period: string[];
  commerce: { type: 'none' | 'object' | 'travel' | 'both'; links: CommerceLink[] };
  editorialPick: boolean;
  featured: boolean;
  deepDive: boolean;
  readingTime: number | null;
  publishedAt: string;
  image: Image | null;
  seoTitle: string;
  seoDescription: string;
}

export interface Thread {
  slug: string;
  title: string;
  question: string;
  description: string;
  order: number;
  current: boolean;
  image: Image | null;
  articles: Article[];
}

/* ------------------------------------------------------------------ */

async function get(path: string): Promise<any> {
  const res = await fetch(`${STRAPI_URL}${path}`, {
    headers: STRAPI_TOKEN ? { Authorization: `Bearer ${STRAPI_TOKEN}` } : {},
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`[content] Strapi ${res.status} on ${path}\n${body.slice(0, 300)}`);
  }
  return res.json();
}

/** ページネーションを全部たどって配列で返す */
async function getAll(collection: string, params: URLSearchParams): Promise<any[]> {
  const rows: any[] = [];
  let page = 1;
  for (;;) {
    const q = new URLSearchParams(params);
    q.set('pagination[page]', String(page));
    q.set('pagination[pageSize]', '100');
    const json = await get(`/api/${collection}?${q}`);
    rows.push(...(json.data ?? []));
    const pageCount = json.meta?.pagination?.pageCount ?? 1;
    if (page >= pageCount) break;
    page += 1;
  }
  return rows;
}

function toImage(media: any): Image | null {
  if (!media?.url) return null;
  const url = media.url.startsWith('http') ? media.url : `${STRAPI_URL}${media.url}`;
  return { url, alt: media.alternativeText ?? '', width: media.width, height: media.height };
}

const isCategory = (s: unknown): s is CategorySlug => CATEGORIES.some((c) => c.slug === s);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

function toArticle(row: any): Article {
  const format: Format = FORMATS.some((f) => f.key === row.format) ? row.format : 'journal';
  const commerce = row.commerce && typeof row.commerce === 'object' ? row.commerce : {};
  return {
    slug: row.slug,
    title: row.title ?? row.slug,
    excerpt: row.excerpt ?? '',
    content: row.content ?? '',
    format,
    layer: Number(row.layer) || 1,
    category: isCategory(row.category?.slug) ? row.category.slug : null,
    secondaryCategories: (row.secondaryCategories ?? []).map((c: any) => c?.slug).filter(isCategory),
    thread: row.thread?.slug ? { slug: row.thread.slug, title: row.thread.title } : null,
    threadOrder: typeof row.threadOrder === 'number' ? row.threadOrder : null,
    topics: strings(row.topics),
    places: strings(row.places),
    period: strings(row.period),
    commerce: {
      type: ['object', 'travel', 'both'].includes(commerce.type) ? commerce.type : 'none',
      links: Array.isArray(commerce.links)
        ? commerce.links.filter((l: any) => l?.url && l?.label)
        : [],
    },
    editorialPick: Boolean(row.editorialPick),
    featured: Boolean(row.featured),
    deepDive: Boolean(row.deepDive),
    readingTime: typeof row.readingTime === 'number' ? row.readingTime : null,
    publishedAt: row.publishedTime ?? row.publishedAt ?? row.createdAt,
    image: toImage(row.coverImage) ?? toImage(row.heroImage),
    seoTitle: row.seoTitle ?? '',
    seoDescription: row.seoDescription ?? row.excerpt ?? '',
  };
}

/* ------------------------------------------------------------------ */

let cache: Promise<{ articles: Article[]; threads: Thread[] }> | null = null;

async function load() {
  if (!STRAPI_URL) {
    if (ALLOW_EMPTY) {
      console.warn('[content] PUBLIC_STRAPI_URL is not set — building an empty site (ALLOW_EMPTY_CONTENT=true).');
      return { articles: [], threads: [] };
    }
    throw new Error(
      '[content] PUBLIC_STRAPI_URL is not set. Set it in Cloudflare Pages, or ALLOW_EMPTY_CONTENT=true for a design-only build.'
    );
  }

  const ap = new URLSearchParams({ locale: LOCALE, sort: 'publishedAt:desc' });
  ap.append('populate[category][fields][0]', 'slug');
  ap.append('populate[secondaryCategories][fields][0]', 'slug');
  ap.append('populate[thread][fields][0]', 'slug');
  ap.append('populate[thread][fields][1]', 'title');
  ap.append('populate[coverImage]', 'true');
  ap.append('populate[heroImage]', 'true');

  const tp = new URLSearchParams({ locale: LOCALE, sort: 'order:asc' });
  tp.append('populate[coverImage]', 'true');

  const [articleRows, threadRows] = await Promise.all([getAll('articles', ap), getAll('threads', tp)]);
  const articles = articleRows.filter((r) => r?.slug).map(toArticle);

  const threads: Thread[] = threadRows
    .filter((r) => r?.slug)
    .map((r) => ({
      slug: r.slug,
      title: r.title ?? r.slug,
      question: r.question ?? '',
      description: r.description ?? '',
      order: r.order ?? 0,
      current: Boolean(r.current),
      image: toImage(r.coverImage),
      articles: articles
        .filter((a) => a.thread?.slug === r.slug)
        .sort((a, b) => (a.threadOrder ?? 999) - (b.threadOrder ?? 999)),
    }))
    .filter((t) => t.articles.length > 0);

  console.log(`[content] ${articles.length} articles, ${threads.length} threads from ${STRAPI_URL}`);
  return { articles, threads };
}

export function getContent() {
  cache ??= load();
  return cache;
}

/* ---- 派生データ ---------------------------------------------------- */

export async function getArticles() {
  return (await getContent()).articles;
}

export async function getThreads() {
  return (await getContent()).threads;
}

export async function getCurrentThread(): Promise<Thread | null> {
  const threads = await getThreads();
  return threads.find((t) => t.current) ?? threads[0] ?? null;
}

export const byFormat = (list: Article[], ...formats: Format[]) => list.filter((a) => formats.includes(a.format));

export function inCategory(list: Article[], slug: CategorySlug) {
  return list.filter((a) => a.category === slug || a.secondaryCategories.includes(slug));
}

/**
 * 関連記事：同じThread → 同じCategory → 近いLayer の順に、自分以外から選ぶ
 */
export function related(all: Article[], a: Article, n = 3): Article[] {
  const others = all.filter((x) => x.slug !== a.slug && x.format !== 'essay');
  const score = (x: Article) =>
    (x.thread && x.thread.slug === a.thread?.slug ? 4 : 0) +
    (x.category && x.category === a.category ? 2 : 0) +
    (Math.abs(x.layer - a.layer) <= 1 ? 1 : 0);
  return others
    .map((x) => ({ x, s: score(x) }))
    .filter(({ s }) => s > 0)
    .sort((p, q) => q.s - p.s)
    .slice(0, n)
    .map(({ x }) => x);
}

/**
 * 収益リンクを出してよいか（マネタイズ方針）
 * - commerce が設定されていて、リンクがある
 * - Layer 1〜2 の記事、または Objects / Field Notes
 * - Essay には出さない
 */
export function showCommerce(a: Article) {
  if (a.commerce.type === 'none' || a.commerce.links.length === 0) return false;
  if (a.format === 'essay') return false;
  return a.layer <= 2 || a.format === 'objects' || a.format === 'field-notes';
}
