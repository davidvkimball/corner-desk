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
    assert.match(page, /Corner Desk/);
    assert.doesNotMatch(page, /—/, 'no em dashes in copy');
    // The print choreography's Motion bundle is served locally and stays small.
    const vendor = await fetch(base + '/vendor/motion-mini.js');
    assert.equal(vendor.status, 200);
    assert.match(vendor.headers.get('content-type') ?? '', /javascript/);
    assert.ok((await vendor.text()).length < 20_000);

    const s1 = await (await post('/api/week', { goal: 'fill the Saturday rush' })).json();
    assert.equal(s1.weeks.length, 1);
    assert.equal(s1.lessons.length, 3);
    assert.ok(meko.memories.some((m) => m.agentId === 'owner'), 'business facts taught on the first run');
    // Offline, each agent's decision trace comes back with the week (no Meko web UI to link to).
    const trace = s1.weeks[0].trace as { agent: string; reasoning: string[] }[];
    assert.deepEqual(trace.map((t) => t.agent).sort(), ['planner', 'reviewer', 'writer']);
    assert.ok(trace.find((t) => t.agent === 'reviewer')!.reasoning.some((r) => r.startsWith('Rejected:')));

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

test('dashboard links into Meko\'s web UI: the datapack page, set once a week runs', async () => {
  const meko = Object.assign(new MemoryMeko(), { uiUrl: async () => 'http://127.0.0.1:7777/datapacks/dp-1' });
  const app = createApp({ meko, llm: new ScriptedLLM(), business: SAMPLE_BUSINESS });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  try {
    assert.equal((await (await fetch(base + '/api/state')).json()).mekoUi, undefined);
    const s = await (await fetch(base + '/api/week', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    assert.equal(s.mekoUi, 'http://127.0.0.1:7777/datapacks/dp-1');
    const page = await (await fetch(base + '/')).text();
    assert.match(page, /id="meko-week"/);
    assert.doesNotMatch(page, /rel="no/, 'no rel attributes on links');
  } finally {
    app.close();
  }
  // The offline stand-in has no web UI, so no links.
  const offline = createApp({ meko: new MemoryMeko(), llm: new ScriptedLLM(), business: SAMPLE_BUSINESS });
  await new Promise<void>((r) => offline.listen(0, '127.0.0.1', r));
  try {
    const port = (offline.address() as AddressInfo).port;
    const s = await (await fetch(`http://127.0.0.1:${port}/api/week`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    assert.equal(s.mekoUi, undefined);
  } finally {
    offline.close();
  }
});

test('HttpMeko.uiUrl is the datapack page at the API address', async () => {
  const { HttpMeko } = await import('../src/meko.ts');
  const fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ data: [{ datapack_id: 'dp 1', datapack_name: 'Bakery' }] }) });
  const meko = new HttpMeko({ baseUrl: 'http://127.0.0.1:7801/', datapack: 'Bakery', fetch });
  assert.equal(await meko.uiUrl(), 'http://127.0.0.1:7801/datapacks/dp%201');
});

test('dashboard: the owner\'s version is kept when learning from it fails', async () => {
  const llm = new ScriptedLLM();
  const app = createApp({ meko: new MemoryMeko(), llm: { complete: async (req) => (req.system.startsWith('You learn') ? Promise.reject(new Error('model is down')) : llm.complete(req)) }, business: SAMPLE_BUSINESS });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const post = (path: string, data: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  try {
    const s1 = await (await post('/api/week', {})).json();
    const res = await post('/api/edit', { index: 1, text: 'My own words.' });
    assert.equal(res.status, 200);
    const s = await res.json();
    assert.equal(s.weeks[0].posts[1].draft, 'My own words.');
    assert.equal(s.weeks[0].posts[1].original, s1.weeks[0].posts[1].draft);
    assert.match(s.learnError, /model is down/);
  } finally {
    app.close();
  }
});

test('dashboard: the owner saves their version of a post and Meko learns from it', async () => {
  const meko = new MemoryMeko();
  const app = createApp({ meko, llm: new ScriptedLLM(), business: SAMPLE_BUSINESS });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const post = (path: string, data: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  try {
    assert.equal((await post('/api/edit', { index: 0, text: 'x' })).status, 400, 'no week yet');
    const s1 = await (await post('/api/week', {})).json();
    const first = s1.weeks[0].posts[0];
    assert.equal((await post('/api/edit', { index: 9, text: 'x' })).status, 400);
    assert.equal((await post('/api/edit', { index: '0', text: 'x' })).status, 400);
    assert.equal((await post('/api/edit', { index: 0, text: 7 })).status, 400);
    assert.equal((await post('/api/edit', { index: 0, text: 'x'.repeat(3001) })).status, 400, 'too long is refused, not cut');
    const same = await (await post('/api/edit', { index: 0, text: ` ${first.draft} ` })).json();
    assert.equal(same.weeks[0].posts[0].editedByOwner, undefined, 'an unchanged edit is not "your version"');
    const mine = first.draft.replace('Come say hi at the counter.', 'See you Saturday.');
    const s = await (await post('/api/edit', { index: 0, text: mine })).json();
    assert.match(s.learned, /owner cut "Come say hi at the counter\." and wrote "See you Saturday\." instead/);
    assert.equal(s.weeks[0].posts[0].draft, mine);
    assert.equal(s.weeks[0].posts[0].editedByOwner, true);
    assert.ok(s.lessons.some((l: { agent: string; text: string }) => l.agent === 'owner' && l.text === s.learned));
    assert.equal(s.weeks[0].posts[0].original, first.draft);
    // A second edit of the same post keeps the owner's text but learns nothing more.
    const again = await (await post('/api/edit', { index: 0, text: first.draft.replace('Come say hi at the counter.', 'See you at the market.') })).json();
    assert.equal(again.learned, null);
    assert.match(again.weeks[0].posts[0].draft, /See you at the market\.$/);
    assert.equal(again.lessons.filter((l: { agent: string }) => l.agent === 'owner').length, 1);
    assert.equal(meko.memories.filter((m) => m.agentId === 'owner' && /^Lesson/.test(m.memory)).length, 1);
    const page = await (await fetch(base + '/')).text();
    assert.match(page, /save my version/);
  } finally {
    app.close();
  }
});

test('findPost: exact topic first, else the one topic containing the words, never a guess', async () => {
  const { findPost } = await import('../src/team.ts');
  const posts = [{ topic: 'Cardamom buns sell out by 10 AM on Saturdays' }, { topic: 'Preorder your Saturday sourdough by 6 PM Friday' }, { topic: 'sourdough' }];
  assert.equal(findPost(posts, 'Sourdough'), posts[2], 'exact match wins over a partial one');
  assert.equal(findPost(posts.slice(0, 2), 'sourdough'), posts[1]);
  assert.equal(findPost(posts.slice(0, 2), 'saturday'), undefined, 'two posts match: ambiguous');
  assert.equal(findPost(posts, 'giveaway'), undefined);
  assert.equal(findPost(posts, '  '), undefined);
});

// A planner that writes long, specific topics the way Claude does, and never plans a giveaway.
const realisticTopics = () => {
  const inner = new ScriptedLLM();
  return {
    async complete(req: { system: string; prompt: string; maxTokens?: number }) {
      const reply = await inner.complete(req);
      if (!req.system.startsWith('You plan')) return reply;
      const topics = ['Cardamom buns sell out by 10 AM on Saturdays', 'Preorder your Saturday sourdough by 6 PM Friday', 'Weekday coffee before work'];
      const posts = (JSON.parse(reply).posts as { channel: string; angle: string }[]).map((p, i) => ({ ...p, topic: topics[i] }));
      return JSON.stringify({ posts });
    },
  };
};

test('dashboard: a result lands on a post the plan really has, by a word from its topic', async () => {
  const app = createApp({ meko: new MemoryMeko(), llm: realisticTopics(), business: SAMPLE_BUSINESS });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const post = (path: string, data: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  try {
    await post('/api/week', { goal: 'fill the Saturday rush' });
    const missing = await post('/api/result', { topic: 'giveaway', outcome: 'flopped' });
    assert.equal(missing.status, 400);
    assert.match((await missing.json()).error, /Preorder your Saturday sourdough by 6 PM Friday/, 'the error lists the topics to pick from');
    assert.equal((await post('/api/result', { topic: 'saturday', outcome: 'flopped' })).status, 400, 'ambiguous');
    const ok = await (await post('/api/result', { topic: 'sourdough', outcome: 'flopped: 2 preorders, most people walked in instead' })).json();
    assert.deepEqual(ok.results, [{ topic: 'Preorder your Saturday sourdough by 6 PM Friday', outcome: 'flopped: 2 preorders, most people walked in instead' }]);
  } finally {
    app.close();
  }
});

test('the demo story records its result on a topic the plan contains, even without a giveaway', async () => {
  const { seedStory } = await import('../scripts/seed.ts');
  const app = createApp({ meko: new MemoryMeko(), llm: realisticTopics(), business: SAMPLE_BUSINESS });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  try {
    await seedStory(base);
    const state = await (await fetch(base + '/api/state')).json();
    assert.equal(state.results.length, 1);
    assert.ok(state.weeks[0].posts.some((p: { plan: { topic: string } }) => p.plan.topic === state.results[0].topic));
  } finally {
    app.close();
  }
});
