/**
 * サイト全体の固定定義（情報設計方針 v1.1）
 */
import type { Article } from './content';

export const SITE = {
  name: 'Genryu Japan',
  nameJa: '源流',
  tagline: 'The Origin of Flow',
  description:
    'Japanese culture, society and everyday life — read from the source. A quiet editorial guide to the ideas behind what you see in Japan.',
};

/** Category は読者が探すための棚。7つに固定 */
export const CATEGORIES = [
  { slug: 'places', name: 'Places', ja: '都市・街・建築・空間', description: 'Cities, streets, place names, architecture and space.' },
  { slug: 'everyday-life', name: 'Everyday Life', ja: '生活・習慣・日用品', description: 'Convenience stores, trains, homes, daily objects and habits.' },
  { slug: 'culture', name: 'Culture', ja: '祭り・信仰・美意識', description: 'Religion, festivals, aesthetics, tradition and custom.' },
  { slug: 'language', name: 'Language', ja: '言葉・名前・訳せない語', description: 'Japanese words, names and the things that do not translate.' },
  { slug: 'food', name: 'Food', ja: '料理・食習慣・店', description: 'Food culture, dishes, drinks, shops and eating habits.' },
  { slug: 'arts', name: 'Arts', ja: '美術・漫画・映画・デザイン', description: 'Fine art, design, manga, film and music.' },
  { slug: 'society', name: 'Society', ja: '働き方・制度・社会現象', description: 'Work, education, institutions and social change.' },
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
export function articleUrl(a: Pick<Article, 'slug' | 'format'>) {
  if (a.format === 'field-notes') return `/field-notes/${a.slug}`;
  if (a.format === 'objects') return `/objects/${a.slug}`;
  return `/articles/${a.slug}`;
}

export const threadUrl = (slug: string) => `/threads/${slug}`;
export const categoryUrl = (slug: string) => `/index/${slug}`;

export const NAV = [
  { href: '/articles', label: 'Journal', ja: '記事' },
  { href: '/threads', label: 'Threads', ja: 'スレッド' },
  { href: '/shelves', label: 'Index', ja: '棚から探す' },
  { href: '/objects', label: 'Objects', ja: '手元に置く日本' },
  { href: '/about', label: 'About', ja: '源流について' },
];

export function formatDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}
