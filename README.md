# Genryu Japan — Frontend

Astroで静的なサイトを作り、Cloudflare Pagesで配信する。内容はCMSから1回の取得でまとめて受け取る。

| ページ | URL |
| --- | --- |
| トップ | `/` |
| 記事 | `/articles/<slug>`、`/field-notes/<slug>`、`/objects/<slug>` |
| Thread | `/threads`、`/threads/<slug>` |
| 棚 | `/shelves`、`/index/<category>` |
| 用語、商品 | `/words`、`/guides` |

## 開発

```bash
npm ci
STAGE=m1 npm run build:fixture   # 試験用の見本で作る（M1: 記事まで）。CMSにはつながない
STAGE=m1 npm test                # 型、単体、ビルド、画面（全段階では STAGE=full または省略）
```

本番のビルドに要る環境変数の名前は `scripts/pull-content.mjs` の先頭にある。値はCloudflare Pagesの設定にだけ置く。

- 見た目の基準は `src/styles/global.css` と `tests/baseline/`。色・書体・影・飾りを足さない。
- `contracts/` と `tests/` は、試験を通すために書き換えない。
- このリポジトリは公開されている。公開前の原稿、企画、内部の名前、認証情報を入れない。コミットの文と、消したファイルも残る。
