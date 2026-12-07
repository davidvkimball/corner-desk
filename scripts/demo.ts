// Offline demo: three weeks of the team on an in-memory Meko with a scripted
// model, no keys, no server. Shows the reviewer's lessons reaching the writer
// through shared memory, and the owner's results changing the plan.
//
//   pnpm demo
import { MemoryMeko } from '../src/meko.ts';
import { ScriptedLLM, SAMPLE_BUSINESS } from '../src/offline.ts';
import { learnFromEdit, recordCustomer, recordResult, runWeek, teachBusiness, type WeekReport } from '../src/team.ts';

const meko = new MemoryMeko();
const llm = new ScriptedLLM();
const business = SAMPLE_BUSINESS;

console.log(`${business.name}: teaching the team ${await teachBusiness(meko, business)} facts.\n`);

const show = (r: WeekReport) => {
  console.log(`Campaign cycle ${r.week}: ${r.goal}`);
  for (const p of r.posts) {
    console.log(`  ${p.plan.channel}, ${p.plan.topic}: ${p.drafts} draft${p.drafts === 1 ? '' : 's'}`);
    console.log(`    "${p.draft}"`);
  }
  console.log(`  Reviewer rejections: ${r.rejections}`);
  if (r.tokens) console.log(`  Model tokens: ${r.tokens.input + r.tokens.output} over ${r.tokens.calls} calls${r.tokens.estimated ? ' (estimated)' : ''}`);
  if (r.context) console.log(`  Meko searches: ${r.context.searches}`);
  for (const l of r.lessonsSaved) console.log(`  Saved to Meko by the reviewer: ${l}`);
  for (const l of r.promoted ?? []) console.log(`  Proven, promoted to collective memory: ${l}`);
  console.log();
};

const week1 = await runWeek(llm, meko, business, 'fill the Saturday rush', 1);
show(week1);

const giveaway = week1.posts.find((p) => p.plan.topic === 'giveaway');
if (giveaway) {
  await recordResult(meko, giveaway.plan, 'flopped: 3 comments, no new customers');
  console.log('Owner: the giveaway flopped (saved to Meko).\n');
}
await recordCustomer(meko, 'Came by at 11 on Saturday and the cardamom buns were sold out again. So sad!');
console.log('Owner pastes a customer comment: the buns were sold out at 11 (saved to Meko as the customer).\n');
const buns = week1.posts[0];
const mine = buns.draft.replace('Come say hi at the counter.', 'See you at the counter, 6 AM to 2 PM.');
const ownerLesson = await learnFromEdit(llm, meko, business, buns.plan, buns.draft, mine);
console.log(`Owner edits the ${buns.plan.channel} post before posting it: "${mine}"`);
console.log(ownerLesson ? `  Saved to Meko as the owner's lesson: ${ownerLesson}\n` : '  Nothing general to learn.\n');

const week2 = await runWeek(llm, meko, business, 'fill the Saturday rush', 2);
show(week2);

const week3 = await runWeek(llm, meko, business, 'sell out the sourdough', 3);
show(week3);
const fromCollective = week3.posts[0]?.context.filter((h) => h.collective).length ?? 0;
console.log(`Cycle 3's first post: the writer read ${fromCollective} lessons from collective memory.`);

console.log(`Rejections: ${week1.rejections}, ${week2.rejections}, ${week3.rejections}. ${meko.memories.length} shared memories, ${llm.calls} model calls.`);
