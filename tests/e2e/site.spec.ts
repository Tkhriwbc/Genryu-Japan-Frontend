import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
// STAGE: 作った範囲。m1=記事まで m2=用語まで m3=商品まで（用語なし） full=すべて
const STAGE = process.env.STAGE ?? 'full',
  WORDS = ['m2', 'full'].includes(STAGE),
  GUIDES = ['m3', 'full'].includes(STAGE);
const PAGES: Record<string, string> = Object.fromEntries(
  Object.entries({
    home: '/',
    journal: '/articles',
    article: '/articles/sample-one',
    'article-long': '/articles/why-does-a-very-long-title',
    'article-senses': '/articles/sample-two-senses',
    'field-note': '/field-notes/sample-field-note',
    essay: '/articles/a-seat-on-the-last-train',
    object: '/objects/sample-object',
    objects: '/objects',
    'field-notes': '/field-notes',
    threads: '/threads',
    thread: '/threads/sample-thread-one',
    index: '/shelves',
    category: '/index/places',
    'category-empty': '/index/food',
    words: '/words',
    word: '/words/sando',
    'word-senses': '/words/ma',
    guides: '/guides',
    'guide-on-sale': '/guides/sample-guide',
    'guide-coming-soon': '/guides/sample-guide-soon',
    'guide-paused': '/guides/sample-guide-paused',
    about: '/about',
    disclosure: '/disclosure',
    privacy: '/privacy',
    contact: '/contact',
    legal: '/legal',
    'not-found': '/no-such-page',
  }).filter(([n]) => (WORDS || !/^word/.test(n)) && (GUIDES || !/^(guide|legal)/.test(n))),
);
const SHOTS = {
  m1: ['home', 'article', 'article-long', 'field-note', 'essay', 'thread', 'index', 'not-found'],
  m2: ['article', 'words', 'word'],
  m3: ['guides', 'guide-on-sale', 'guide-paused'],
  full: ['home', 'article'],
}[STAGE]!;
const SIZE: Record<number, number> = { 375: 667, 390: 844, 768: 1024, 1280: 800, 1440: 900 },
  A = PAGES.article;
const at = (w: number) => ({ viewport: { width: w, height: SIZE[w] }, hasTouch: w < 1000 });
const settle = async (p: Page) => {
  await p.evaluate(async () => {
    await document.fonts.ready;
    for (const i of [...document.images]) {
      i.loading = 'eager';
      await i.decode().catch(() => {});
    }
  });
};
for (const w of Object.keys(SIZE).map(Number))
  test.describe(`${w}px`, () => {
    test.use(at(w));
    test(`UI-01 横はみ出しとスクリプトのエラーがない ${w}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      for (const [n, u] of Object.entries(PAGES)) {
        await page.goto(u);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
          n,
        ).toBeLessThanOrEqual(0);
      }
      expect(errors).toEqual([]);
    });
  });
for (const [name, w] of [
  ['mobile', 390],
  ['desktop', 1280],
] as const)
  test.describe(name, () => {
    test.use(at(w));
    test(`UI-02 axeの重大・深刻が0件 ${name}`, async ({ page }) => {
      test.setTimeout(120_000);
      for (const [n, u, scheme] of [
        ...Object.entries(PAGES).map(([n, u]) => [n, u, 'light'] as const),
        ...(w === 390 ? Object.entries(PAGES).map(([n, u]) => [`${n} 暗い配色`, u, 'dark'] as const) : []),
      ]) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(u);
        const r = await new AxeBuilder({ page: page as any })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(
          r.violations
            .filter((v) => ['serious', 'critical'].includes(v.impact!))
            .map((v) => `${n}: ${v.id} ${v.nodes[0].target}`),
        ).toEqual([]);
      }
    });
    test(`UI-13 基準画像と一致する ${name}`, async ({ page }) => {
      test.setTimeout(120_000);
      const out = process.env.UX_SHOTS;
      for (const n of SHOTS) {
        await page.goto(PAGES[n]);
        await settle(page);
        if (out) await page.screenshot({ path: `${out}/${n}-${name}.png` });
        await expect.soft(page).toHaveScreenshot(`${n}-${name}.png`, { fullPage: true });
      }
      if (!WORDS) return;
      await page.goto(A);
      await settle(page);
      await page.locator('a.term').nth(1).scrollIntoViewIfNeeded();
      await page.locator('a.term').nth(1).click();
      await page.waitForTimeout(200);
      if (out) await page.screenshot({ path: `${out}/note-${name}.png` });
      await expect.soft(page.locator('#note')).toHaveScreenshot(`note-${name}.png`);
    });
    test(`UI-03 用語補足の開閉 ${name}`, async ({ page }) => {
      test.skip(!WORDS, '用語の画面がまだない');
      await page.goto(A);
      const t = page.locator('a.term'),
        note = page.locator('#note');
      await t.nth(0).click();
      await expect(note).toBeVisible();
      await expect(note).toContainText('参道');
      await expect(t.nth(0)).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(note).toBeHidden();
      await expect(t.nth(0)).toBeFocused();
      await t.nth(0).click();
      await page.mouse.click(5, 300);
      await expect(note).toBeHidden();
      await expect(t.nth(0)).toHaveAttribute('aria-expanded', 'false');
      await t.nth(0).click();
      await expect(note).toBeVisible();
      await t.nth(0).click(); // 同じ語をもう一度押すと閉じる
      await expect(note).toBeHidden();
      await t.nth(0).click();
      await note.getByRole('button', { name: 'Close' }).click();
      await expect(note).toBeHidden();
      await expect(t.nth(0)).toBeFocused();
    });
    test(`UI-04 補足が画面からはみ出さず、語を隠さない ${name}`, async ({ page }) => {
      test.skip(!WORDS, '用語の画面がまだない');
      for (const u of [A, PAGES['article-long'], PAGES['article-senses']]) {
        await page.goto(u);
        const t = page.locator('a.term');
        for (let i = 0; i < (await t.count()); i++) {
          await t.nth(i).scrollIntoViewIfNeeded();
          await t.nth(i).click();
          await page.waitForTimeout(80);
          const n = (await page.locator('#note').boundingBox())!,
            a = (await t.nth(i).boundingBox())!,
            v = page.viewportSize()!;
          expect(n.x).toBeGreaterThanOrEqual(0);
          expect(n.x + n.width).toBeLessThanOrEqual(v.width + 1);
          expect(n.y + n.height).toBeLessThanOrEqual(v.height + 1);
          expect(a.y + a.height <= n.y + 1 || a.y >= n.y + n.height - 1).toBe(true);
          await page.keyboard.press('Escape');
        }
      }
    });
  });
test.describe('マウス', () => {
  test.use(at(1280));
  test('UI-17 重ねて少し待つと補足が開き、離れると閉じる。押すと開いたままになる', async ({ page }) => {
    test.skip(!WORDS, '用語の画面がまだない');
    await page.goto(A);
    const t = page.locator('a.term').first(),
      note = page.locator('#note');
    const over = async () => {
      await page.mouse.move(5, 300);
      const b = (await t.boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
    };
    await t.scrollIntoViewIfNeeded();
    await over();
    await page.mouse.move(5, 300); // 通り過ぎただけでは開かない
    await page.waitForTimeout(500);
    await expect(note).toBeHidden();
    await over();
    await expect(note).toBeVisible();
    await expect(note).not.toBeFocused();
    const n = (await note.boundingBox())!;
    await page.mouse.move(n.x + 40, n.y + 40, { steps: 6 }); // 補足の上へ移れる
    await page.waitForTimeout(500);
    await expect(note).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(note).toBeHidden();
    await over();
    await expect(note).toBeVisible();
    await page.mouse.move(5, 300);
    await expect(note).toBeHidden();
    await expect(t).toHaveAttribute('aria-expanded', 'false');
    await over();
    await expect(note).toBeVisible();
    await page.mouse.down();
    await page.mouse.up();
    await page.mouse.move(5, 300);
    await page.waitForTimeout(500);
    await expect(note).toBeVisible();
    await expect(note).toBeFocused();
  });
});
test.describe('導線', () => {
  test.use(at(390));
  test('UI-05 キーボードだけで補足を読み、詳しいページへ行ける', async ({ page }) => {
    test.skip(!WORDS, '用語の画面がまだない');
    await page.goto(A);
    const t = page.locator('a.term').first();
    await t.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#note')).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/words\/sando/);
    await page.goto(A);
    await page.locator('a.term').first().focus();
    await page.keyboard.press('Space');
    await expect(page.locator('#note')).toBeVisible();
  });
  test('UI-06 同じ語の補足は初出だけ、意味が違えば別に開く', async ({ page }) => {
    test.skip(!WORDS, '用語の画面がまだない');
    await page.goto(A);
    await expect(page.locator('a.term[data-term="sando"]')).toHaveCount(1);
    await page.goto(PAGES['article-senses']);
    await page.locator('a.term[data-term="ma--timing"]').click();
    await expect(page.locator('#note')).toContainText('Sense two');
    await expect(page.locator('#note')).toContainText('Test note, sense two');
  });
  test('UI-18 日本語は、最初の1回だけ添える。別の文字を書いた箇所と、英語になった語には添えない', async ({ page }) => {
    test.skip(!WORDS, '用語の画面がまだない');
    await page.goto(A);
    const ja = page.locator('.prose .tj');
    await expect(ja).toHaveCount(1);
    await expect(ja).toHaveText('参道');
    await expect(ja).toHaveAttribute('lang', 'ja');
    const link = page.locator('a[rel~="sponsored"]').first(); // 提携リンクに、どの記事からかが入る
    await expect(link).toHaveAttribute('href', /[?&]sub_id=sample_one(&|$)/);
  });
  test('UI-07 告知が、最初の提携リンクより前にある', async ({ page }) => {
    test.skip(!WORDS, '用語の画面がまだない');
    await page.goto(A);
    expect(
      await page.evaluate(() => {
        const d = document.querySelector('.disc'),
          l = document.querySelector('a[rel~="sponsored"]');
        return !!d && !!l && !!(d.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING);
      }),
    ).toBe(true);
    for (const u of [PAGES.essay, PAGES['article-long']]) {
      await page.goto(u);
      await expect(page.locator('.disc')).toHaveCount(0);
      await expect(page.locator('a[rel~="sponsored"]')).toHaveCount(0);
    }
  });
  test('UI-08 記事から商品へ進め、状態ごとに購入ボタンが変わる', async ({ page }) => {
    test.skip(!GUIDES, '商品の画面がまだない');
    await page.goto(A);
    await page.locator('aside[aria-label="From Genryu"] a').click(); // 記事から商品へ
    await expect(page).toHaveURL(new RegExp(`${PAGES['guide-on-sale']}#from=sample-one$`));
    // どの記事から来たかを、購入ページへ引き継ぐ
    await expect(page.locator('a.btn').first()).toHaveAttribute(
      'href',
      /^https:\/\/example\.com\/checkout-sample\?.*utm_campaign=sample-one$/,
    );
    await page.goto('about:blank');
    await page.goto(PAGES['guide-on-sale']);
    await expect(page.locator('a.btn').first()).toHaveAttribute('href', 'https://example.com/checkout-sample');
    await expect(page.locator('.buy')).toContainText('You will leave this site');
    for (const n of ['guide-coming-soon', 'guide-paused']) {
      await page.goto(PAGES[n]);
      await expect(page.locator('a.btn')).toHaveCount(0);
    }
  });
  test('UI-09 メニューは焦点を閉じ込め、Escで閉じて元へ戻る', async ({ page }) => {
    await page.goto('/');
    const b = page.locator('.hd .menu-btn');
    await b.click();
    const d = page.locator('#drawer');
    await expect(d).toBeVisible();
    for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
    expect(
      await page.evaluate(
        () =>
          !document.activeElement ||
          document.activeElement === document.body ||
          !!document.activeElement.closest('#drawer'),
      ),
    ).toBe(true);
    await page.keyboard.press('Escape');
    await expect(d).toBeHidden();
    await expect(b).toBeFocused();
  });
  test('UI-10 出典の番号と戻る矢印', async ({ page }) => {
    await page.goto(A);
    await page.locator('sup.cite a').first().click();
    await expect(page).toHaveURL(/#src-s1$/);
    await page.locator('#src-s1 .back').click();
    await expect(page).toHaveURL(/#ref-s1$/);
  });
  test('UI-11 検索向けの情報', async ({ page }) => {
    await page.goto(A);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      'https://genryu-japan.com/articles/sample-one',
    );
    const j = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
    expect(j.datePublished).toMatch(/^2026-/);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      /^https:\/\/genryu-japan\.com\/img\/.*-og\.jpg$/,
    );
    for (const n of ['guide-paused', 'legal', 'category-empty', 'not-found'].filter((x) => PAGES[x])) {
      await page.goto(PAGES[n]);
      await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex');
    }
  });
  test('UI-15 行動の記録が、決めた項目だけで1回ずつ送られ、端末に何も残らない', async ({ page, context }) => {
    // 本番のホスト名のときだけ送る。通信はせず、dist の中身を返す
    const sent: any[] = [];
    await page.exposeFunction('__sent', (b: string) => sent.push(JSON.parse(b)));
    await page.addInitScript(() => {
      navigator.sendBeacon = (_u, b) => ((window as any).__sent(b), true);
    });
    await context.route('https://genryu-japan.com/**', async (r) => {
      const res = await page.request.get(
        r.request().url().replace('https://genryu-japan.com', 'http://127.0.0.1:4321'),
      );
      await r.fulfill({ response: res });
    });
    await context.route(
      (u) => !['genryu-japan.com', '127.0.0.1'].includes(u.hostname),
      (r) => r.fulfill({ body: 'ok' }),
    ); // 外へは出さない
    const P = 'https://genryu-japan.com',
      only = (e: string) => sent.filter((x) => x.e === e);
    await page.goto(P + A);
    await expect.poll(() => only('article_view').length).toBe(1);
    expect(sent[0]).toEqual({
      v: 1,
      e: 'article_view',
      p: A,
      t: 'sample-one',
      r: 'direct',
      d: 'mobile',
    });
    if (WORDS) {
      await page.locator('.offers').scrollIntoViewIfNeeded();
      await expect.poll(() => only('offer_view').length).toBe(1);
      const [tab] = await Promise.all([context.waitForEvent('page'), page.locator('.offers a').first().click()]);
      await tab.close();
      await expect.poll(() => only('offer_click').length).toBe(1);
      for (let i = 0; i < 2; i++) {
        await page.locator('a.term').first().click();
        await page.keyboard.press('Escape');
      }
      await expect.poll(() => only('term_open').map((x) => x.t)).toEqual(['sando']);
    }
    await page.locator('.related h3 a, .related a').first().click();
    await expect.poll(() => only('related_click').length).toBe(1);
    await expect.poll(() => only('article_view').length).toBe(2);
    expect(only('article_view')[1].r).toBe('internal');
    if (GUIDES) {
      await page.goto(P + PAGES['guide-on-sale']);
      await page.locator('a.btn').first().click();
      await expect.poll(() => [only('product_view').length, only('checkout_click').length]).toEqual([1, 1]);
      await page.goto(P + PAGES['guide-paused']);
      await expect.poll(() => only('product_view').length).toBe(2);
      expect(only('checkout_click').length).toBe(1);
    }
    await page.goto(P + A);
    expect(await page.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length])).toEqual([
      '',
      0,
      0,
    ]);
    const n = sent.length;
    await page.goto(A); // 本番以外では送らない
    await page.waitForTimeout(300);
    expect(sent.length).toBe(n);
  });
  test('UI-14 押せる場所の高さが44px以上', async ({ page }) => {
    for (const n of ['guide-on-sale', 'home', 'journal', 'article'].filter((x) => PAGES[x])) {
      await page.goto(PAGES[n]);
      for (const b of await page.locator('a.btn, button, .ftr nav a').all())
        if (await b.isVisible())
          expect((await b.boundingBox())!.height, `${n} ${await b.textContent()}`).toBeGreaterThanOrEqual(44);
    }
  });
  test('UI-16 トップの動きは止められ、動きを減らす設定では始まらない', async ({ browser }) => {
    const c = await browser.newContext({
        ...at(390),
        reducedMotion: 'no-preference',
        baseURL: 'http://127.0.0.1:4321',
      }),
      p = await c.newPage(),
      moving = () => p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
    await p.goto('/');
    await expect(p.locator('.pause')).toHaveText('(Pause)');
    expect(await moving()).toBeGreaterThan(0);
    await p.locator('.pause').click();
    await expect(p.locator('.pause')).toHaveText('(Play)');
    await p.waitForTimeout(3200); // 円は一度だけ描いて止まる
    expect(await moving()).toBe(0);
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.reload();
    await expect(p.locator('.pause')).toBeHidden();
    expect(await moving()).toBe(0);
    await c.close();
  });
});
test.describe('JavaScriptなし', () => {
  test.use({ ...at(390), javaScriptEnabled: false });
  test('UI-12 本文・用語・出典・購入・メニューが使える', async ({ page }) => {
    await page.goto(A);
    if (WORDS) {
      await page.locator('a.term').first().click();
      await expect(page).toHaveURL(/#w-sando$/);
      await expect(page.locator('#w-sando')).toBeVisible();
    }
    await expect(page.locator('.gnav')).toBeVisible();
    if (GUIDES) {
      await page.goto(PAGES['guide-on-sale']);
      await expect(page.locator('a.btn').first()).toBeVisible();
    }
  });
});
