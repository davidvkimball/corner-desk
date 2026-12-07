// Shared memory proof: two separate processes, each with its own Meko client and no other link.
// Process A is the reviewer: it saves a lesson tagged with a fresh run id. Process B is a writer
// started afterwards: it searches Meko and must find that exact lesson, attributed to the reviewer.
//
//   meko start && export MEKO_TOKEN=$(meko token)
//   node scripts/proof.ts            # prints what each process did, then PASS or FAIL
//
// Uses its own datapack ("Corner Desk shared memory proof", or MEKO_DATAPACK), so the bakery's
// memories are untouched. MEKO_URL as in week.ts.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { HttpMeko } from '../src/meko.ts';
import { AGENTS } from '../src/team.ts';

const meko = () => new HttpMeko({ baseUrl: process.env.MEKO_URL, token: process.env.MEKO_TOKEN, datapack: process.env.MEKO_DATAPACK ?? 'Corner Desk shared memory proof' });
const lessonFor = (run: string) => `Lesson for writers: always say the coffee counter opens at 6 AM (proof run ${run}).`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const [role, run] = process.argv.slice(2);
if (role === 'teach') {
  await meko().add(lessonFor(run), AGENTS.reviewer);
  console.log(`[process ${process.pid}, reviewer] saved to Meko: "${lessonFor(run)}"`);
} else if (role === 'read') {
  const client = meko();
  // Meko may take a moment to index a new memory.
  for (let attempt = 1; attempt <= 10; attempt++) {
    const hits = await client.search('lesson for writers coffee counter opens', AGENTS.writer, 8);
    const hit = hits.find((h) => h.memory.includes(`proof run ${run}`));
    if (hit) {
      console.log(`[process ${process.pid}, writer] searched Meko (attempt ${attempt}) and read: "${hit.memory}", saved by agent "${hit.agentId}"`);
      process.exit(hit.agentId === AGENTS.reviewer ? 0 : 3);
    }
    await sleep(1000);
  }
  console.log(`[process ${process.pid}, writer] did not find the lesson for run ${run} after 10 searches.`);
  process.exit(2);
} else {
  const id = randomUUID().slice(0, 8);
  const self = fileURLToPath(import.meta.url);
  console.log(`Shared memory proof, run ${id}: two processes that share nothing but Meko.\n`);
  const a = spawnSync(process.execPath, [self, 'teach', id], { stdio: 'inherit', env: process.env });
  if (a.status !== 0) {
    console.log('\nFAIL: the reviewer process could not save to Meko (is `meko start` running and MEKO_TOKEN set?).');
    process.exit(1);
  }
  const b = spawnSync(process.execPath, [self, 'read', id], { stdio: 'inherit', env: process.env });
  console.log(b.status === 0 ? '\nPASS: a lesson one agent saved in one process reached another agent in a new process, through Meko alone.' : '\nFAIL: the writer process did not read the reviewer\'s lesson from Meko.');
  process.exit(b.status === 0 ? 0 : 1);
}
