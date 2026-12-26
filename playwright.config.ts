import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: '/tmp/pw-out',
  workers: 2,
  timeout: 30_000,
  reporter: 'line',
  snapshotPathTemplate: `tests/baseline/${process.env.STAGE ?? 'full'}/{arg}{ext}`,
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.02, animations: 'disabled' } },
  use: {
    baseURL: 'http://127.0.0.1:4321',
    reducedMotion: 'reduce',
    colorScheme: 'light',
    launchOptions: {
      executablePath: process.env.CHROME_PATH || undefined,
      // 試験から本番や外部へは、アイコンの取得も含めて、つながない
      args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'],
    },
  } as any,
  webServer: { command: 'node tests/serve.mjs', url: 'http://127.0.0.1:4321/', reuseExistingServer: true },
});
