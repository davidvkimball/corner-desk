import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server.ts';
import { MemoryMeko } from '../src/meko.ts';
import { ScriptedLLM, SAMPLE_BUSINESS } from '../src/offline.ts';

test('dashboard API: run a week, record a result, run again', async () => {
  const meko = new MemoryMeko();
  const app = createApp({ meko, llm: new ScriptedLLM(), business: SAMPLE_BUSINESS });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const post = (path: string, data: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  try {
    const page = await (await fetch(base + '/')).text();
    assert.match(page, /CORNER DESK/);
    assert.doesNotMatch(page, /—/, 'no em dashes in copy');

    const s1 = await (await post('/api/week', { goal: 'fill the Saturday rush' })).json();
    assert.equal(s1.weeks.length, 1);
    assert.equal(s1.lessons.length, 3);
    assert.ok(meko.memories.some((m) => m.agentId === 'owner'), 'business facts taught on the first run');

    const bad = await post('/api/result', { topic: 'nope', outcome: 'x' });
    assert.equal(bad.status, 400);
    const r = await (await post('/api/result', { topic: 'giveaway', outcome: 'flopped: 3 comments' })).json();
    assert.deepEqual(r.results, [{ topic: 'giveaway', outcome: 'flopped: 3 comments' }]);

    assert.equal((await post('/api/customer', { text: '  ' })).status, 400);
    assert.equal((await post('/api/customer', { text: 5 })).status, 400);
    assert.equal((await post('/api/customer', null)).status, 400);
    const c = await (await post('/api/customer', { text: 'The cardamom buns were sold out at 11.' })).json();
    assert.deepEqual(c.customers, ['The cardamom buns were sold out at 11.']);
    assert.ok(meko.memories.some((m) => m.agentId === 'customer'));

    const s2 = await (await post('/api/week', { goal: 'fill the Saturday rush' })).json();
    assert.equal(s2.weeks[1].rejections, 0);
    assert.ok(!s2.weeks[1].posts.some((p: { plan: { topic: string } }) => p.plan.topic === 'giveaway'));
    assert.equal((await fetch(base + '/nope')).status, 404);
  } finally {
    app.close();
  }
});

test('dashboard API refuses cross-site and non-JSON posts, and bad JSON is a 400', async () => {
  const app = createApp({ meko: new MemoryMeko(), llm: new ScriptedLLM(), business: SAMPLE_BUSINESS });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  try {
    assert.equal((await fetch(base + '/api/week', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
    assert.equal((await fetch(base + '/api/week', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' })).status, 403);
    assert.equal((await fetch(base + '/api/week', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' }, body: '{}' })).status, 403);
    assert.equal((await fetch(base + '/api/result', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' })).status, 400);
    const { request } = await import('node:http');
    const status = await new Promise<number>((r) => request(base + '/api/state', { headers: { host: 'evil.example:4600' } }, (res) => { res.resume(); r(res.statusCode ?? 0); }).end());
    assert.equal(status, 403);
  } finally {
    app.close();
  }
});
