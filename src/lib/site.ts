/**
 * サイト全体の固定定義（情報設計方針 v1.1）
 */
export const SITE = {
  name: 'Genryu Japan',
  nameJa: '源流',
  tagline: 'The Origin of Flow',
  description:
    'Japanese culture, society and everyday life — read from the source. A quiet editorial guide to the ideas behind what you see in Japan.',
};

/**
 * 記事の中で、用語が最初に出たときの書き方。オーナーが画面試作で選ぶ（仕様E-3、F-8）
 *   romaji        sandō
 *   romaji-kanji  sandō (参道)
 *   kanji-romaji  参道 (sandō)
 * 英語に定着した語（loanword）と、原稿で別の文字を書いた箇所には付けない。2回目からは romaji だけ
 */
export type TermStyle = 'romaji' | 'romaji-kanji' | 'kanji-romaji';
export const TERM_STYLE: TermStyle = (import.meta.env.TERM_STYLE as TermStyle) || 'romaji-kanji';
/** マウスを重ねて少し待つと補足が開く（PCだけ）。クリックとキーボードの動きは変わらない（仕様E-3、F-8） */
export const TERM_HOVER: boolean = String(import.meta.env.TERM_HOVER ?? true) === 'true';

/**
 * 売主の表示（/legal）が決まったか。src/pages/legal の文を専門家に確かめて埋めたら、ここを true に変える（仕様F-5、G-6）。
 * それまでは、商品が販売中でも「準備中」として出し、/legal も作らない
 */
export const LEGAL_READY: boolean = String(import.meta.env.LEGAL_READY ?? false) === 'true';

/** 提携リンクに、どの記事から来たかの印を付ける。人は区別しない。印の名前は提携先ごとに違う（partner.subIdParam）。
 *  英数字と _ しか使えない提携先があるので、ハイフンは _ に変える。月次の集計で元に戻す */
export function subIdUrl(url: string, param: string | null, slug: string) {
  if (!param) return url;
  const u = new URL(url);
  u.searchParams.set(param, slug.replaceAll('-', '_'));
  return u.toString();
}

/** Category は読者が探すための棚。7つに固定 */
export const CATEGORIES = [
  {
    slug: 'places',
    name: 'Places',
    ja: '都市・街・建築・空間',
    description: 'Cities, streets, place names, architecture and space.',
  },
  {
    slug: 'everyday-life',
    name: 'Everyday Life',
    ja: '生活・習慣・日用品',
    description: 'Convenience stores, trains, homes, daily objects and habits.',
  },
  {
    slug: 'culture',
    name: 'Culture',
    ja: '祭り・信仰・美意識',
    description: 'Religion, festivals, aesthetics, tradition and custom.',
  },
  {
    slug: 'language',
    name: 'Language',
    ja: '言葉・名前・訳せない語',
    description: 'Japanese words, names and the things that do not translate.',
  },
  {
    slug: 'food',
    name: 'Food',
    ja: '料理・食習慣・店',
    description: 'Food culture, dishes, drinks, shops and eating habits.',
  },
  {
    slug: 'arts',
    name: 'Arts',
    ja: '美術・漫画・映画・デザイン',
    description: 'Fine art, design, manga, film and music.',
  },
  {
    slug: 'society',
    name: 'Society',
    ja: '働き方・制度・社会現象',
    description: 'Work, education, institutions and social change.',
  },
] as const;

export type CategorySlug = (typeof CATEGORIES)[number]['slug'];

export function categoryName(slug: CategorySlug | null | undefined) {
  return CATEGORIES.find((c) => c.slug === slug)?.name ?? '';
}

/** Format は読ませ方の器 */
export const FORMATS = [
  { key: 'journal', label: 'Journal' },
  { key: 'deep-dive', label: 'Deep Dive' },
  { key: 'field-notes', label: 'Field Notes' },
  { key: 'notes', label: 'Notes' },
  { key: 'essay', label: 'Essay' },
  { key: 'objects', label: 'Objects' },
] as const;

export type Format = (typeof FORMATS)[number]['key'];

export function formatLabel(key: Format) {
  return FORMATS.find((f) => f.key === key)?.label ?? 'Journal';
}

/** URL 方針：Category や Layer を URL に含めない */
export function articleUrl(a: { slug: string; format: Format }) {
  if (a.format === 'field-notes') return `/field-notes/${a.slug}`;
  if (a.format === 'objects') return `/objects/${a.slug}`;
  return `/articles/${a.slug}`;
}

/** 書き出したファイル名（/articles/ma.html）を、公開するURL（/articles/ma）にする */
export const cleanPath = (p: string) => p.replace(/\.html$/, '').replace(/^\/index$/, '') || '/';
export const threadUrl = (slug: string) => `/threads/${slug}`;
export const categoryUrl = (slug: string) => `/index/${slug}`;

export function formatDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric' });
}
