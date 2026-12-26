/** 本文のMarkdownをHTMLにする。使える記法は仕様C-6。HTMLの直書きは文字として表示する */
import { Marked, type Tokens } from 'marked';

export interface TermView {
  slug: string;
  ja: string;
  kana: string;
  romaji: string;
  displayForm: string | null;
  loanword: boolean;
  senses: { key: string; label: string; gloss: string; short: string }[];
}
export interface Rendered {
  html: string;
  terms: { slug: string; sense: string | null }[];
  words: number;
}
interface Options {
  terms: Map<string, TermView>;
  sources: { key: string }[];
  images: Map<
    string,
    { src: string; srcset: string; width: number; height: number; alt: string; caption: string | null; credit: string }
  >;
  notes?: boolean;
  /** 用語が最初に出たときの書き方。仕様E-3 */
  termStyle?: 'romaji' | 'romaji-kanji' | 'kanji-romaji';
  /** 公開中のURL。ここにないサイト内のリンクは、文字だけにする */
  paths?: Map<string, string | null>;
}

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safe = (href: string) => (/^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(href) ? href : null);
/** その日本語が、1つの語として書かれているか。「時間」の中の「間」は数えない */
const alone = (md: string, ja: string) => {
  const c = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー]';
  return new RegExp(`(?<!${c})${ja.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!${c})`, 'u').test(md);
};
/** 用語の表記。英語に定着した語は立体、それ以外は斜体 */
export const termLabel = (t: TermView) => t.displayForm ?? t.romaji;
const word = (t: TermView | undefined, label: string) =>
  t && t.loanword ? esc(label) : `<i lang="ja-Latn">${esc(label)}</i>`;

export function render(md: string, o: Options): Rendered {
  const used: Rendered['terms'] = [],
    seen = new Set<string>(),
    met = new Set<string>(),
    ids = new Set<string>(),
    cites = new Map<string, number>();
  let quiet = o.notes === false ? 1 : 0; // 見出しと引用の中では補足を付けない
  const m = new Marked({ gfm: true, breaks: false });
  m.use({
    extensions: [
      {
        name: 'term',
        level: 'inline',
        start: (s: string) => s.indexOf('[['),
        tokenizer(s: string) {
          const x = /^\[\[([a-z0-9-]+)(?:#([a-z0-9-]+))?(?:\|([^|\]\n]+))?\]\]/.exec(s);
          return x ? { type: 'term', raw: x[0], slug: x[1], sense: x[2] ?? null, label: x[3] ?? null } : undefined;
        },
        renderer(k: any) {
          const t = o.terms.get(k.slug),
            label = k.label ?? (t ? termLabel(t) : k.slug.replace(/-/g, ' ')),
            id = k.sense ? `${k.slug}--${k.sense}` : k.slug;
          if (!t || quiet || seen.has(id)) return word(t, label);
          seen.add(id);
          used.push({ slug: k.slug, sense: k.sense });
          const link = (inner: string) => `<a class="term" href="#w-${id}" data-term="${id}">${inner}</a>`;
          // 日本語を添えるのは、記事の中で最初の1回だけ。別の文字を書いた箇所、英語に定着した語、
          // 原稿がその日本語をすでに書いている記事には添えない
          const first =
            !met.has(k.slug) && !t.loanword && !alone(md, t.ja) && label.toLowerCase() === termLabel(t).toLowerCase();
          met.add(k.slug);
          if (!first || !o.termStyle || o.termStyle === 'romaji') return link(word(t, label));
          const ja = `<span lang="ja" class="tj">${esc(t.ja)}</span>`;
          return o.termStyle === 'romaji-kanji' ? `${link(word(t, label))} (${ja})` : `${link(ja)} (${word(t, label)})`;
        },
      },
      {
        name: 'cite',
        level: 'inline',
        start: (s: string) => s.indexOf('[^'),
        tokenizer(s: string) {
          const x = /^\[\^(s[1-9][0-9]?)\]/.exec(s);
          return x ? { type: 'cite', raw: x[0], key: x[1] } : undefined;
        },
        renderer(k: any) {
          const n = o.sources.findIndex((x) => x.key === k.key) + 1;
          if (!n) return '';
          const c = (cites.get(k.key) ?? 0) + 1;
          cites.set(k.key, c);
          return `<sup class="cite"><a href="#src-${k.key}"${c === 1 ? ` id="ref-${k.key}"` : ''} aria-label="Source ${n}">${n}</a></sup>`;
        },
      },
    ],
    renderer: {
      html(t: Tokens.HTML | Tokens.Tag) {
        return esc(t.text);
      },
      heading(t: Tokens.Heading) {
        quiet++;
        const inner = this.parser.parseInline(t.tokens);
        quiet--;
        const b =
          inner
            .replace(/<[^>]+>/g, '')
            .replace(/&[a-z]+;/g, '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\w\s\u3040-\u30ff\u4e00-\u9faf-]/g, '')
            .trim()
            .replace(/[\s-]+/g, '-')
            .slice(0, 50) || 'section';
        // 先頭の h- は、画面の部品が使う id（main、note など）と重ならないようにするため
        let id = `h-${b}`;
        for (let n = 2; ids.has(id); n++) id = `h-${b}-${n}`;
        ids.add(id);
        const d = Math.min(3, Math.max(2, t.depth));
        return `<h${d} id="${id}">${inner}</h${d}>\n`;
      },
      blockquote(t: Tokens.Blockquote) {
        quiet++;
        const inner = this.parser.parse(t.tokens);
        quiet--;
        return `<blockquote>${inner}</blockquote>\n`;
      },
      link(t: Tokens.Link) {
        quiet++;
        const inner = this.parser.parseInline(t.tokens);
        quiet--;
        const href = safe(t.href);
        if (!href || href.startsWith('#')) return inner;
        const at = href.split('#')[0];
        if (href.startsWith('/') && o.paths) {
          if (!o.paths.has(at)) return inner;
          const slug = o.paths.get(at);
          return `<a href="${esc(href)}"${slug ? ` data-e="related_click" data-t="${slug}"` : ''}>${inner}</a>`;
        }
        return `<a href="${esc(href)}"${/^https?:/.test(href) ? ' rel="noopener"' : ''}>${inner}</a>`;
      },
      image(t: Tokens.Image) {
        const im = o.images.get(t.href.replace(/^asset:/, ''));
        if (!im) return '';
        return `<figure><img src="${im.src}" srcset="${im.srcset}" sizes="(min-width: 700px) 38rem, 100vw" width="${im.width}" height="${im.height}" alt="${esc(im.alt)}" loading="lazy" decoding="async"><figcaption>${im.caption ? `${esc(im.caption)} ` : ''}<span>${esc(im.credit)}</span></figcaption></figure>`;
      },
      paragraph(t: Tokens.Paragraph) {
        const inner = this.parser.parseInline(t.tokens);
        return /^<figure>/.test(inner) ? `${inner}\n` : `<p>${inner}</p>\n`;
      },
    },
  });
  const html = m.parse(md) as string;
  return { html, terms: used, words: md.split(/\s+/).filter(Boolean).length };
}
