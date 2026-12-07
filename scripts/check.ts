// Check a real setup before the first run: every Meko call Corner Desk makes, once, on a scratch
// datapack ("Corner Desk check", so the business's own datapack stays clean), plus one Claude call.
//
//   meko start
//   export MEKO_TOKEN=$(meko token) ANTHROPIC_API_KEY=...
//   pnpm check
import { HttpMeko } from '../src/meko.ts';
import { ClaudeLLM } from '../src/llm.ts';
import { runCheck } from '../src/check.ts';

const meko = new HttpMeko({ baseUrl: process.env.MEKO_URL, token: process.env.MEKO_TOKEN, datapack: 'Corner Desk check', knowledgeDir: '.corner-desk/check' });
const llm = process.env.ANTHROPIC_API_KEY ? new ClaudeLLM() : undefined;
console.log(`Checking Meko at ${process.env.MEKO_URL ?? 'http://127.0.0.1:7777'}${process.env.MEKO_TOKEN ? '' : ' (MEKO_TOKEN is not set)'}\n`);
const steps = await runCheck(meko, llm);
const mark = { ok: 'ok  ', warn: 'WARN', fail: 'FAIL', skip: 'skip' } as const;
for (const s of steps) console.log(`${mark[s.status]}  ${s.name}: ${s.detail}`);
const failed = steps.filter((s) => s.status === 'fail').length;
console.log(failed ? `\n${failed} step${failed === 1 ? '' : 's'} failed. Copy this output into the next session's notes.` : '\nAll calls work. Next: pnpm start, or node scripts/week.ts plan "fill the Saturday rush".');
process.exit(failed ? 1 : 0);
