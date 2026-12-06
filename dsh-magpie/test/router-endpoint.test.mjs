import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRouterEndpoint } from '../lib/router-endpoint.js';
import { ROUTER_BASE_PATH } from '../lib/auto-route.js';
import { ROUTER_PATH } from '../lib/router.js';

async function freeOrigin() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  await new Promise((resolve) => server.close(resolve));
  return origin;
}

test('恢复已保存的路由端口并转发，卸载释放后可再次复用', async (t) => {
  const origin = await freeOrigin(), calls = [];
  const savedBaseURL = `${origin}${ROUTER_PATH}/`;
  const router = { handle(req, res) { calls.push(req.url); res.end('ok'); } };
  for (let restart = 0; restart < 2; restart++) {
    const endpoint = createRouterEndpoint({ router, savedBaseURL });
    t.after(() => endpoint.stop());
    await endpoint.ready;
    assert.equal(endpoint.baseURL(), origin);
    assert.equal(await (await fetch(savedBaseURL)).text(), 'ok');
    await endpoint.stop();
    assert.equal(endpoint.baseURL(), undefined);
  }
  assert.equal(calls.length, 2);
});

test('旧端口已被宿主占用时单独监听，宿主仍可处理它自己的请求', async (t) => {
  const host = createServer((_req, res) => { res.writeHead(401); res.end(); });
  await new Promise((resolve) => host.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => host.close(resolve)));
  const origin = `http://127.0.0.1:${host.address().port}`;
  const endpoint = createRouterEndpoint({ router: { handle: (_req, res) => res.end('router') }, savedBaseURL: `${origin}${ROUTER_BASE_PATH}` });
  t.after(() => endpoint.stop());
  await endpoint.ready;
  assert.match(endpoint.baseURL(), /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.notEqual(endpoint.baseURL(), origin);
  assert.equal(await (await fetch(`${endpoint.baseURL()}${ROUTER_PATH}/models`)).text(), 'router');
  assert.equal((await fetch(`${origin}${ROUTER_PATH}/models`)).status, 401);
});

test('只恢复有效的旧路由地址，其余情况使用系统分配的回环端口', async (t) => {
  const origin = await freeOrigin();
  for (const savedBaseURL of [
    undefined,
    `http://example.com:1234${ROUTER_PATH}/`, `http://0.0.0.0:1234${ROUTER_PATH}/`,
    `${origin.replace('http:', 'https:')}${ROUTER_PATH}/`, `${origin}/v1/`,
    `${origin.replace('://', '://user:pass@')}${ROUTER_PATH}/`, `${origin}${ROUTER_PATH}/?token=x`,
  ]) {
    const endpoint = createRouterEndpoint({ router: {}, savedBaseURL });
    t.after(() => endpoint.stop());
    await endpoint.ready;
    assert.match(endpoint.baseURL(), /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.notEqual(endpoint.baseURL(), origin);
    await endpoint.stop();
  }
});
