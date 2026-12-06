// Starts the dashboard. `--demo` (or no keys) runs offline with an in-memory
// Meko and the scripted model; otherwise it uses Meko local and Claude.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createApp } from '../src/server.ts';
import { HttpMeko, MemoryMeko } from '../src/meko.ts';
import { ClaudeLLM } from '../src/llm.ts';
import { ScriptedLLM, SAMPLE_BUSINESS } from '../src/offline.ts';
import type { Business, WeekReport } from '../src/team.ts';

const business: Business = process.env.BUSINESS ? JSON.parse(readFileSync(process.env.BUSINESS, 'utf8')) : SAMPLE_BUSINESS;
const demo = process.argv.includes('--demo') || !process.env.MEKO_TOKEN || !process.env.ANTHROPIC_API_KEY;
const meko = demo ? new MemoryMeko() : new HttpMeko({ baseUrl: process.env.MEKO_URL, token: process.env.MEKO_TOKEN, datapack: process.env.MEKO_DATAPACK ?? business.name });
const llm = demo ? new ScriptedLLM() : new ClaudeLLM();
const port = Number(process.env.PORT ?? 4600);

// For real runs, share the week counter (and the last week's posts) with scripts/week.ts, so
// Meko's conversations and artifacts never get two "week 1"s.
const STATE = '.corner-desk-last-week.json';
const weeksBefore = !demo && existsSync(STATE) ? Number((JSON.parse(readFileSync(STATE, 'utf8')) as { week?: number }).week ?? 0) : 0;
const onWeek = demo ? undefined : (r: WeekReport) => writeFileSync(STATE, JSON.stringify({ week: r.week, posts: r.posts.map((p) => p.plan) }, null, 2));

createApp({ meko, llm, business, weeksBefore, onWeek }).listen(port, '127.0.0.1', () => {
  console.log(`Corner Desk for ${business.name}: http://127.0.0.1:${port}/ (${demo ? 'offline demo: in-memory Meko, scripted model' : 'Meko local + Claude'})`);
});
