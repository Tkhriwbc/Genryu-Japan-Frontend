import { FEATURES, SNAPSHOT, VIEW, hasPage } from '../lib/content';
/**
 * 公開されている版の一覧。CMSはこれを見て「反映済み」を判定し、features を見て、ページのない種類の公開を断る。
 * 確認用サイトでは版だけを出す
 */
export const GET = () => {
  const key = (i: any) => `${i.kind}:${i.externalId}:${i.locale}`,
    pub = VIEW === 'published';
  // ページが要るのに、まだ作れないものは、載せない（載せると「反映済み」になってしまう）
  const shown = SNAPSHOT.items.filter((i) => !i.path || hasPage(i));
  const paths = Object.fromEntries(shown.map((i) => [key(i), i.path]).filter(([, p]) => p));
  return new Response(
    JSON.stringify({
      schemaVersion: '1',
      view: VIEW,
      builtAt: new Date().toISOString(),
      snapshotAt: SNAPSHOT.at,
      snapshotHash: SNAPSHOT.hash,
      items: pub ? Object.fromEntries(shown.map((i) => [key(i), i.hash])) : {},
      hashes: pub ? [] : SNAPSHOT.items.map((i) => i.hash),
      features: [...FEATURES].sort(),
      commit: process.env.CF_PAGES_COMMIT_SHA ?? null,
      ...(pub ? { paths } : {}),
    }),
    { headers: { 'content-type': 'application/json' } },
  );
};
