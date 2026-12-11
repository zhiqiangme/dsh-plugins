/**
 * 版本检查：本插件当前运行的版本 vs npm 上的 latest。
 *
 * 浏览器半侧通过 DSH 官方 pluginManager 安装更新，由宿主管理 profile 锁与失败恢复；
 * 版本探测放在宿主半侧以复用宿主代理策略并避开浏览器跨源限制。
 */

import { readFileSync } from 'node:fs';

const PACKAGE = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
export const PACKAGE_NAME = PACKAGE.name;
export const RUNNING_VERSION = PACKAGE.version;

/** 同时询问官方源与国内镜像，取成功答复中的最高版本。 */
export const DEFAULT_REGISTRIES = Object.freeze([
  'https://registry.npmjs.org',
  'https://registry.npmmirror.com',
]);

const REGISTRY_TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 10 * 60_000;

/** 比较 `x.y.z[-pre]` 版本号；非法版本返回 NaN。 */
export function compareVersions(a, b) {
  const parse = (value) => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(String(value ?? '').trim());
    return match ? { nums: match.slice(1, 4).map(Number), pre: match[4] ?? '' } : undefined;
  };
  const left = parse(a);
  const right = parse(b);
  if (!left || !right) return Number.NaN;
  for (let index = 0; index < 3; index += 1) {
    if (left.nums[index] !== right.nums[index]) return left.nums[index] - right.nums[index];
  }
  if (left.pre === right.pre) return 0;
  if (!left.pre) return 1;
  if (!right.pre) return -1;
  return left.pre < right.pre ? -1 : 1;
}

function encodePackageName(name) {
  return name.startsWith('@') ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name);
}

async function fetchLatest(registry, name, { fetchImpl, timeoutMs }) {
  const url = `${registry.replace(/\/+$/, '')}/-/package/${encodePackageName(name)}/dist-tags`;
  try {
    const response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return { ok: false, registry, reason: `HTTP ${response.status}` };
    const body = await response.json();
    const latest = typeof body?.latest === 'string' ? body.latest : '';
    if (Number.isNaN(compareVersions(latest, latest))) {
      return { ok: false, registry, reason: '答复里没有 latest 版本' };
    }
    return { ok: true, registry, latest };
  } catch (error) {
    return { ok: false, registry, reason: error instanceof Error ? error.message : String(error) };
  }
}

export async function checkLatestVersion(options = {}) {
  const name = options.name ?? PACKAGE_NAME;
  const current = options.current ?? RUNNING_VERSION;
  const registries = options.registries ?? DEFAULT_REGISTRIES;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? REGISTRY_TIMEOUT_MS;

  const answers = await Promise.all(
    registries.map((registry) => fetchLatest(registry, name, { fetchImpl, timeoutMs })),
  );
  const ok = answers.filter((answer) => answer.ok);
  const checkedAt = new Date().toISOString();
  if (ok.length === 0) {
    return {
      ok: false,
      name,
      currentVersion: current,
      checkedAt,
      reason: answers.map((answer) => `${answer.registry}：${answer.reason}`).join('；'),
    };
  }
  const best = ok.reduce((left, right) => (compareVersions(right.latest, left.latest) > 0 ? right : left));
  return {
    ok: true,
    name,
    currentVersion: current,
    latestVersion: best.latest,
    updateAvailable: compareVersions(best.latest, current) > 0,
    registry: best.registry,
    checkedAt,
  };
}

/** 带 10 分钟缓存的版本检查器；失败不缓存，并发请求合并为一次。 */
export function createVersionChecker(options = {}) {
  const ttlMs = options.ttlMs ?? CACHE_TTL_MS;
  const now = options.now ?? Date.now;
  let cached;
  let inflight;
  return async ({ force = false } = {}) => {
    if (!force && cached && now() - cached.at < ttlMs) return cached.value;
    if (inflight) return inflight;
    inflight = checkLatestVersion(options)
      .then((value) => {
        cached = value.ok ? { at: now(), value } : undefined;
        return value;
      })
      .finally(() => {
        inflight = undefined;
      });
    return inflight;
  };
}
