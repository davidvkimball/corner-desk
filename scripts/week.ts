// Real run: the team on a local Meko server with Claude.
//
//   meko start                             # start Meko local (github.com/yugabyte/meko)
//   export MEKO_TOKEN=$(meko token) ANTHROPIC_API_KEY=...
//   node scripts/week.ts plan "fill the Saturday rush"
//   node scripts/week.ts result "sourdough" "flopped: 2 preorders, most people walked in instead"
//   (any word from one planned topic; it lists the topics if none or several match)
//   node scripts/week.ts customer "the cardamom buns were sold out at 11"
//
// Options by environment: MEKO_URL (default http://127.0.0.1:7777), MEKO_DATAPACK
// (default the business name), CLAUDE_MODEL, BUSINESS (path to a JSON file shaped like
// src/offline.ts SAMPLE_BUSINESS; default the sample bakery).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { HttpMeko } from '../src/meko.ts';
import { ClaudeLLM } from '../src/llm.ts';
import { SAMPLE_BUSINESS, ScriptedLLM } from '../src/offline.ts';
import { findPost, recordCustomer, recordResult, runWeek, teachBusiness, type Business, type PlannedPost } from '../src/team.ts';

const business: Business = process.env.BUSINESS ? JSON.parse(readFileSync(process.env.BUSINESS, 'utf8')) : SAMPLE_BUSINESS;
// Without ANTHROPIC_API_KEY the scripted model stands in (in its own datapack), so Meko can be tried without a key.
const scripted = !process.env.ANTHROPIC_API_KEY;
const meko = new HttpMeko({ baseUrl: process.env.MEKO_URL, token: process.env.MEKO_TOKEN, datapack: process.env.MEKO_DATAPACK ?? (scripted ? `${business.name} (scripted)` : business.name) });
if (scripted) console.log('No ANTHROPIC_API_KEY: using the scripted model with the real Meko.');
const STATE = scripted ? '.corner-desk-last-week-scripted.json' : '.corner-desk-last-week.json';

const [command, ...args] = process.argv.slice(2);
if (command === 'plan') {
  const goal = args.join(' ') || 'bring in new customers this week';
  const last = existsSync(STATE) ? (JSON.parse(readFileSync(STATE, 'utf8')) as { week: number }) : { week: 0 };
  const added = await teachBusiness(meko, business);
  if (added) console.log(`Taught the team ${added} new facts.`);
  const report = await runWeek(scripted ? new ScriptedLLM() : new ClaudeLLM(), meko, business, goal, last.week + 1);
  writeFileSync(STATE, JSON.stringify({ week: report.week, posts: report.posts.map((p) => p.plan) }, null, 2));
  console.log(`\nWeek ${report.week}: ${goal}`);
  for (const p of report.posts) {
    console.log(`\n${p.plan.channel}: ${p.plan.topic} (${p.plan.angle}), ${p.drafts} draft${p.drafts === 1 ? '' : 's'}${p.problems.length ? ', NOT APPROVED' : ''}`);
    console.log(p.draft);
    if (p.problems.length) console.log(`Reviewer: ${p.problems.join(' ')}`);
    if (p.error) console.log(`Stopped early: ${p.error}`);
  }
  console.log(`\nReviewer rejections: ${report.rejections}`);
  if (report.tokens) console.log(`Model tokens: ${report.tokens.input} in, ${report.tokens.output} out, ${report.tokens.calls} calls`);
  if (report.context) console.log(`Meko searches: ${report.context.searches}. Meko's own estimate (200 tokens a memory, 1000 a knowledge chunk): sent ${report.context.sent}, saved ${report.context.saved} against sending the whole knowledge base`);
  for (const l of report.lessonsSaved) console.log(`New shared lesson: ${l}`);
  for (const l of report.promoted ?? []) console.log(`Proven, promoted to Meko's collective memory: ${l}`);
  if (report.conversations) console.log(`Decision traces: one Meko conversation per agent (open \`meko ui\`, Conversations).`);
  if (report.traceError) console.log(`Decision trace not recorded: ${report.traceError}`);
} else if (command === 'result') {
  const [topic, ...outcome] = args;
  const last = existsSync(STATE) ? (JSON.parse(readFileSync(STATE, 'utf8')) as { posts: PlannedPost[] }) : { posts: [] };
  const post = findPost(last.posts, topic ?? '');
  if (!post) {
    console.log(`No single post from the last cycle matches "${topic ?? ''}". Topics: ${last.posts.map((p) => p.topic).join('; ') || 'none yet'}`);
    process.exit(1);
  }
  await recordResult(meko, post, outcome.join(' ') || 'no result given');
  console.log(`Saved to Meko: ${post.topic}: ${outcome.join(' ')}`);
} else if (command === 'customer') {
  await recordCustomer(meko, args.join(' '));
  console.log(`Saved to Meko as the customer: ${args.join(' ')}`);
} else {
  console.log('Usage: node scripts/week.ts plan "<goal>" | result "<topic>" "<outcome>" | customer "<what a customer said>"');
  process.exit(1);
}
