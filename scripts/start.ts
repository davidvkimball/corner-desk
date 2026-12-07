// Starts the dashboard. `--demo` (or no keys) runs offline with an in-memory
// Meko and the scripted model; otherwise it uses Meko local and Claude.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createApp } from '../src/server.ts';
import { HttpMeko, MemoryMeko } from '../src/meko.ts';
import { ClaudeLLM } from '../src/llm.ts';
import { ScriptedLLM, SAMPLE_BUSINESS } from '../src/offline.ts';
import type { Business, WeekReport } from '../src/team.ts';
import { seedStory } from './seed.ts';

const business: Business = process.env.BUSINESS ? JSON.parse(readFileSync(process.env.BUSINESS, 'utf8')) : SAMPLE_BUSINESS;
// --demo, or no MEKO_TOKEN: everything in memory. MEKO_TOKEN without ANTHROPIC_API_KEY: the real Meko
// with the scripted model, so anyone with Meko local can see the shared memory work without an API key.
const demo = process.argv.includes('--demo') || !process.env.MEKO_TOKEN;
const scripted = demo || !process.env.ANTHROPIC_API_KEY;
const meko = demo ? new MemoryMeko() : new HttpMeko({ baseUrl: process.env.MEKO_URL, token: process.env.MEKO_TOKEN, datapack: process.env.MEKO_DATAPACK ?? (scripted ? `${business.name} (scripted)` : business.name) });
const llm = scripted ? new ScriptedLLM() : new ClaudeLLM();
const port = Number(process.env.PORT ?? 4600);

// For real runs, share the week counter (and the last week's posts) with scripts/week.ts, so
// Meko's conversations and artifacts never get two "week 1"s.
const STATE = scripted ? '.corner-desk-last-week-scripted.json' : '.corner-desk-last-week.json';
const weeksBefore = !demo && existsSync(STATE) ? Number((JSON.parse(readFileSync(STATE, 'utf8')) as { week?: number }).week ?? 0) : 0;
const onWeek = demo ? undefined : (r: WeekReport) => writeFileSync(STATE, JSON.stringify({ week: r.week, posts: r.posts.map((p) => p.plan) }, null, 2));

// --seed (offline only): open on the finished three-cycle story instead of an empty page.
const seed = demo && process.argv.includes('--seed');
createApp({ meko, llm, business, weeksBefore, onWeek }).listen(port, '127.0.0.1', async () => {
  if (seed) await seedStory(`http://127.0.0.1:${port}`).catch((e) => console.warn(`Could not run the demo story: ${(e as Error).message}`));
  console.log(`Corner Desk for ${business.name}: http://127.0.0.1:${port}/ (${demo ? 'offline demo: in-memory Meko, scripted model' : scripted ? 'Meko local + scripted model (no ANTHROPIC_API_KEY)' : 'Meko local + Claude'})`);
});
