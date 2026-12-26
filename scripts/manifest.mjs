/**
 * 前の版の一覧（build-manifest.json）を取得し、契約（BuildManifest）と公開済み項目のパスを検証する。
 */
import fs from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const schema = JSON.parse(fs.readFileSync(new URL('../contracts/v1/genryu.schema.json', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
ajv.addSchema(schema, 'genryu');
const checkBuildManifest = ajv.compile({ $ref: 'genryu#/$defs/BuildManifest' });

const KEY_RE = /^(article|term|thread|partner|offer|product):[a-z][a-z0-9-]{2,79}:en$/;
const PATH_RE = /^\/[^\s?#]+$/;
const NEEDS_PATH_RE = /^(article|thread|product):/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchWithRetry(url, { token, retryMs = Number(process.env.RETRY_MS ?? 2000) } = {}) {
  let last = '';
  for (let n = 0; n < 4; n++) {
    if (n) await sleep(retryMs * 2 ** (n - 1));
    try {
      const r = await fetch(url, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(20_000),
      });
      if (r.ok || r.status === 404) return r;
      last = `HTTP ${r.status}`;
      if (r.status === 401 || r.status === 403) break;
    } catch (e) {
      last = e.message;
    }
  }
  throw new Error(last);
}

export function validatePublishedManifest(data) {
  if (!checkBuildManifest(data)) {
    const err = checkBuildManifest.errors?.[0];
    return { ok: false, reason: `契約に合わない（${err?.instancePath || '/'} ${err?.message || 'invalid'}）` };
  }
  if (data.view !== 'published') return { ok: false, reason: `view が published ではない（${data.view}）` };
  if (Number.isNaN(Date.parse(data.snapshotAt))) return { ok: false, reason: 'snapshotAt が日時として読めない' };
  if (!data.paths) return { ok: false, reason: 'paths がない' };
  for (const [k, p] of Object.entries(data.paths)) {
    if (!KEY_RE.test(k)) return { ok: false, reason: `paths のキーが不正（${k}）` };
    if (!PATH_RE.test(p) || p.includes('//')) return { ok: false, reason: `paths のURLが不正（${k}）` };
  }
  for (const k of Object.keys(data.items)) {
    if (!KEY_RE.test(k)) return { ok: false, reason: `items のキーが不正（${k}）` };
    if (NEEDS_PATH_RE.test(k) && !Object.prototype.hasOwnProperty.call(data.paths, k)) {
      return { ok: false, reason: `公開済み項目のパスを照合できない（${k}）` };
    }
  }
  return { ok: true };
}

export async function loadPublishedManifest(from, opts = {}) {
  if (!from) return { ok: false, reason: '取得先が指定されていない' };
  let data;
  if (/^https?:/.test(from)) {
    let r;
    try {
      r = await fetchWithRetry(from, opts);
    } catch (e) {
      return { ok: false, reason: `接続できない: ${e.message}` };
    }
    if (!r.ok) return { ok: false, reason: `HTTP ${r.status}` };
    try {
      data = await r.json();
    } catch {
      return { ok: false, reason: 'JSONとして読めない' };
    }
  } else {
    if (!fs.existsSync(from)) return { ok: false, reason: 'ファイルが見つからない' };
    try {
      data = JSON.parse(fs.readFileSync(from, 'utf8'));
    } catch {
      return { ok: false, reason: 'JSONとして読めない' };
    }
  }
  const v = validatePublishedManifest(data);
  if (!v.ok) return v;
  return { ok: true, manifest: data };
}
