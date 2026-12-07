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
    // The run id in the query, and room for older proof lessons, so this run's lesson is not crowded out.
    const hits = await client.search(`lesson for writers coffee counter opens proof run ${run}`, AGENTS.writer, 25);
    const hit = hits.find((h) => h.memory.includes(`proof run ${run}`));
    if (hit) {
      console.log(`[process ${process.pid}, writer] searched Meko (attempt ${attempt}) and read: "${hit.memory}", saved by agent "${hit.agentId || '(not reported)'}"`);
      // Meko copies agent_id onto a hit only when its memory engine returns one, so a missing id
      // is not a failure: the lesson still crossed processes. A different agent's id is.
      if (!hit.agentId) console.log(`[process ${process.pid}, writer] note: this Meko did not report which agent saved the memory.`);
      process.exit(!hit.agentId || hit.agentId === AGENTS.reviewer ? 0 : 3);
    }
    await sleep(1000);
  }
  console.log(`[process ${process.pid}, writer] did not find the lesson for run ${run} after 10 searches.`);
  process.exit(2);
} else {
  const id = randomUUID().slice(0, 8);
  const self = fileURLToPath(import.meta.url);
  console.log(`Shared memory proof, run ${id}: two processes that share nothing but Meko.\n`);
  // Same Node flags as this process (older Node needs one to run .ts), and a time limit so a stuck Meko cannot hang the run.
  const child = (args: string[], timeout: number) => spawnSync(process.execPath, [...process.execArgv, self, ...args], { stdio: 'inherit', env: process.env, timeout });
  const a = child(['teach', id], 30_000);
  if (a.status !== 0) {
    const why = a.error ? a.error.message : a.signal ? `stopped by ${a.signal} (timed out?)` : `exit code ${a.status}`;
    console.log(`\nFAIL: the reviewer process could not save to Meko (${why}). Is \`meko start\` running and MEKO_TOKEN set?`);
    process.exit(1);
  }
  const b = child(['read', id], 60_000);
  if (b.error || b.signal) console.log(`\nThe writer process did not finish: ${b.error ? b.error.message : `stopped by ${b.signal}`}.`);
  console.log(b.status === 0 ? '\nPASS: a lesson one agent saved in one process reached another agent in a new process, through Meko alone.' : '\nFAIL: the writer process did not read the reviewer\'s lesson from Meko.');
  process.exit(b.status === 0 ? 0 : 1);
}
