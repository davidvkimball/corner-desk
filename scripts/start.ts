// Starts the dashboard. `--demo` (or no keys) runs offline with an in-memory
// Meko and the scripted model; otherwise it uses Meko local and Claude.
import { readFileSync } from 'node:fs';
import { createApp } from '../src/server.ts';
import { HttpMeko, MemoryMeko } from '../src/meko.ts';
import { ClaudeLLM } from '../src/llm.ts';
import { ScriptedLLM, SAMPLE_BUSINESS } from '../src/offline.ts';
import type { Business } from '../src/team.ts';

const business: Business = process.env.BUSINESS ? JSON.parse(readFileSync(process.env.BUSINESS, 'utf8')) : SAMPLE_BUSINESS;
const demo = process.argv.includes('--demo') || !process.env.MEKO_TOKEN || !process.env.ANTHROPIC_API_KEY;
const meko = demo ? new MemoryMeko() : new HttpMeko({ baseUrl: process.env.MEKO_URL, token: process.env.MEKO_TOKEN, datapack: process.env.MEKO_DATAPACK ?? business.name });
const llm = demo ? new ScriptedLLM() : new ClaudeLLM();
const port = Number(process.env.PORT ?? 4600);

createApp({ meko, llm, business }).listen(port, '127.0.0.1', () => {
  console.log(`Corner Desk for ${business.name}: http://127.0.0.1:${port}/ (${demo ? 'offline demo: in-memory Meko, scripted model' : 'Meko local + Claude'})`);
});
