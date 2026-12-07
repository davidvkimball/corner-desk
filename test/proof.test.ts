// Runs scripts/proof.ts against a tiny in-process stand-in for Meko's REST API (same envelope and routes as HttpMeko expects).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('proof script: one process saves a lesson, a second one reads it from Meko, PASS', async () => {
  const memories: { id: string; memory: string; agent_id: string }[] = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : undefined;
    const send = (data: unknown) => res.end(JSON.stringify({ data }));
    if (req.url === '/api/v1/datapacks' && req.method === 'GET') return send([]);
    if (req.url === '/api/v1/datapacks' && req.method === 'POST') return send({ datapack_id: 'dp-1' });
    if (req.url === '/api/v1/datapacks/dp-1/memories') {
      memories.push({ id: `m${memories.length}`, memory: body.text, agent_id: body.agent_id });
      return send({ results: [{ id: `m${memories.length - 1}` }] });
    }
    if (req.url === '/api/v1/datapacks/dp-1/search') return send({ results: { memory: memories.map((m) => ({ ...m, score: 0.9 })) } });
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  try {
    const script = fileURLToPath(new URL('../scripts/proof.ts', import.meta.url));
    const child = spawn(process.execPath, [script], { env: { ...process.env, MEKO_URL: `http://127.0.0.1:${port}`, MEKO_TOKEN: 't' } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    const code = await new Promise<number>((r) => child.on('close', (c) => r(c ?? -1)));
    assert.equal(code, 0, out);
    assert.match(out, /PASS/);
    assert.equal(memories.length, 1);
    assert.equal(memories[0].agent_id, 'reviewer');
    assert.match(out, /saved by agent "reviewer"/);
    // Two different processes did the saving and the reading.
    const pids = [...out.matchAll(/\[process (\d+)/g)].map((m) => m[1]);
    assert.equal(new Set(pids).size, 2);
  } finally {
    server.close();
  }
});
