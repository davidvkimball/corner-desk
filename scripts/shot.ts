// Screenshot of the dashboard after three offline weeks, for the README and the video plan.
//   node scripts/shot.ts docs/dashboard.png   (needs Firefox)
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server.ts';
import { MemoryMeko } from '../src/meko.ts';
import { ScriptedLLM, SAMPLE_BUSINESS } from '../src/offline.ts';

const out = resolve(process.argv[2] ?? 'docs/dashboard.png');
const app = createApp({ meko: new MemoryMeko(), llm: new ScriptedLLM(), business: SAMPLE_BUSINESS });
await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
const post = (path: string, data: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const week1 = await (await post('/api/week', { goal: 'fill the Saturday rush' })).json();
// The owner rewrites the first post's sign-off, so later weeks show the owner's lesson at work.
const first = week1.weeks[0].posts[0];
await post('/api/edit', { index: 0, text: first.draft.replace('Come say hi at the counter.', 'See you at the counter, 6 AM to 2 PM.') });
await post('/api/result', { topic: 'giveaway', outcome: 'flopped: 3 comments, no new customers' });
await post('/api/customer', { text: 'Came by at 11 on Saturday and the cardamom buns were sold out again.' });
await post('/api/week', { goal: 'sell out the sourdough' });
// The Saturday goal last, so the posts on screen answer the customer and drop the flopped giveaway.
await post('/api/week', { goal: 'fill the Saturday rush' });
const profile = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'cd-shot-'));
const code = await new Promise((r) => spawn('firefox', ['--headless', '--no-remote', '--profile', profile, '--window-size=1280,1760', '--screenshot', out, base + '/'], { stdio: 'ignore' }).on('exit', r));
app.close();
console.log(code === 0 ? `Saved ${out}` : `firefox exited ${code}`);
