# Genryu Japan — Frontend

Astro（静的生成）＋ Strapi v5（Railway）＋ Cloudflare Pages。
情報設計方針 v1.1・マネタイズ方針（広告なし・英語優先）に沿った構成です。

## URL

| ページ | URL |
|---|---|
| トップ | `/` |
| 記事（Journal / Deep Dive / Notes / Essay） | `/articles/<slug>` ・一覧 `/articles` |
| Field Notes | `/field-notes/<slug>` ・一覧 `/field-notes` |
| Objects | `/objects/<slug>` ・一覧 `/objects` |
| Thread | `/threads/<slug>` ・一覧 `/threads` |
| Category（棚） | `/index/<category>` ・一覧 `/shelves` |
| About（Zen / Gen / Zine・FAQ） | `/about` |

- `/index` 単体は `/`（トップの index.html）と衝突するため、棚の一覧は `/shelves` に置いています
- 旧URL（`/en/...`）は `public/_redirects` で新URLへ転送します
- Layer は画面に出さず、トップの並び（文化 → 社会 → 個人 → 内面）と収益リンクの出し分けにだけ使います

## 環境変数（Cloudflare Pages）

| 変数 | 必須 | 内容 |
|---|---|---|
| `PUBLIC_STRAPI_URL` | ✓ | 例 `https://genryu-japan-cms-production.up.railway.app` |
| `STRAPI_TOKEN` | | Public 権限で読めない場合の読み取り専用トークン（ビルド時のみ） |
| `SITE_URL` | | canonical / sitemap 用。既定は pages.dev。独自ドメイン取得後に変更 |
| `PUBLIC_NEWSLETTER_URL` | | 設定すると記事末尾に購読リンクを表示 |
| `ALLOW_EMPTY_CONTENT` | | `true` で Strapi なしのデザイン確認ビルド（本番では使わない） |

Strapi の取得に失敗した場合、ビルドはエラーで止まります（記事が抜けたまま公開されないため）。

## 画像・動画（ヒーロー）

- `public/images/hero/{dawn|day|dusk|night}-{1|2|3}.jpg` — 時間帯ごとに3枚。無い枠はグレーの仮置き
- `public/video/hero.mp4`（任意で `hero.webm`）— 背景に薄く流れる動画。5〜10秒ループ、2〜4MB 目安
- 鳥獣戯画・浮世絵などは、各館のパブリックドメイン／オープンアクセス画像を使い、出典を記録しておく

## 開発

```bash
npm install
PUBLIC_STRAPI_URL=https://... npm run dev
```

## Strapi → 自動再ビルド

Cloudflare Pages の Settings → Builds → Deploy hooks でフックURLを作り、
Strapi 管理画面の Settings → Webhooks に登録（Entry publish / unpublish / update）。
