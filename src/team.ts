// The marketing team: a planner, a writer and a reviewer for one small business.
// They never pass notes to each other directly. Everything one agent learns goes
// into Meko, and every agent searches Meko before it acts, so a lesson the
// reviewer teaches once (for example "never promise free delivery") reaches the
// writer next week without anyone wiring it through.
import type { ContextStore, MemoryHit } from './meko.ts';
import { type LLM, parseJson } from './llm.ts';

export interface Business {
  name: string;
  what: string;
  /** Facts and rules the owner wants every agent to know. */
  facts: string[];
}

export interface PlannedPost {
  channel: string;
  topic: string;
  angle: string;
}

export interface Review {
  ok: boolean;
  problems: string[];
  /** A general rule for writers, saved to shared memory when the reviewer finds a repeatable mistake. */
  lesson?: string;
}

export interface PostResult {
  plan: PlannedPost;
  draft: string;
  /** Drafts written before the reviewer passed one (1 means right first time). */
  drafts: number;
  problems: string[];
  /** Memories the writer read before its first draft. */
  context: MemoryHit[];
  /** Set when a model or Meko call failed for this post; the rest of the week still ran. */
  error?: string;
}

export interface WeekReport {
  week: number;
  goal: string;
  posts: PostResult[];
  /** Reviewer rejections this week: falls as the team learns. */
  rejections: number;
  lessonsSaved: string[];
}

export const AGENTS = { owner: 'owner', planner: 'planner', writer: 'writer', reviewer: 'reviewer' } as const;
const MAX_DRAFTS = 3;

const bullets = (hits: MemoryHit[]) => (hits.length ? hits.map((h) => `- (${h.agentId}) ${h.memory}`).join('\n') : '- (nothing yet)');

/** First run: the owner's facts become shared memories. Safe to call again; it skips facts already stored. */
export async function teachBusiness(meko: ContextStore, business: Business): Promise<number> {
  let added = 0;
  for (const fact of business.facts) {
    const hits = await meko.search(fact, AGENTS.owner, 5);
    if (hits.some((h) => h.memory.trim() === fact.trim())) continue;
    await meko.add(fact, AGENTS.owner);
    added++;
  }
  return added;
}

/** The owner reports how a post did; the planner reads these next week. */
export async function recordResult(meko: ContextStore, post: PlannedPost, outcome: string): Promise<void> {
  await meko.add(`Result: ${post.channel} post about ${post.topic} (${post.angle}): ${outcome}`, AGENTS.owner);
}

export async function plan(llm: LLM, meko: ContextStore, business: Business, goal: string, count = 3): Promise<{ posts: PlannedPost[]; context: MemoryHit[] }> {
  const context = dedupe([
    ...(await meko.search(`Result: what worked and what flopped, ${goal}`, AGENTS.planner, 6)),
    ...(await meko.search(`${business.name} customers audience ${goal}`, AGENTS.planner, 6)),
  ]);
  const ask = {
    system: `You plan social posts for ${business.name}, ${business.what}. Use the team's shared memory: repeat what worked, drop what flopped. Reply with JSON only.`,
    prompt: `Goal this week: ${goal}\n\nShared memory:\n${bullets(context)}\n\nPlan exactly ${count} posts. JSON: {"posts":[{"channel":"Instagram|Facebook|Email|Google Business","topic":"...","angle":"..."}]}`,
  };
  let posts: PlannedPost[] = [];
  for (let attempt = 0; attempt < 2 && !posts.length; attempt++) {
    try {
      posts = toPosts(parseJson<{ posts?: unknown }>(await llm.complete(ask)).posts).slice(0, count);
    } catch (e) {
      if (attempt) throw e;
    }
  }
  if (!posts.length) throw new Error('The planner did not return any posts.');
  return { posts, context };
}

export async function write(llm: LLM, meko: ContextStore, business: Business, post: PlannedPost, problems: string[] = []): Promise<{ draft: string; context: MemoryHit[] }> {
  const context = dedupe([
    ...(await meko.search(`${post.topic} ${post.angle}`, AGENTS.writer, 5)),
    ...(await meko.search(`lesson for writers rules voice never always ${post.channel}`, AGENTS.writer, 6)),
  ]);
  const fix = problems.length ? `\n\nThe reviewer sent the last draft back:\n${problems.map((p) => `- ${p}`).join('\n')}\nFix every point.` : '';
  const draft = await llm.complete({
    system: `You write ${post.channel} posts for ${business.name}, ${business.what}. Follow every rule and lesson in the shared memory. Reply with the post text only.`,
    prompt: `Topic: ${post.topic}\nAngle: ${post.angle}\n\nShared memory:\n${bullets(context)}${fix}`,
    maxTokens: 1200,
  });
  return { draft: draft.trim(), context };
}

export async function review(llm: LLM, meko: ContextStore, business: Business, post: PlannedPost, draft: string): Promise<Review> {
  const context = dedupe([
    ...(await meko.search(`rules never always claims ${draft}`, AGENTS.reviewer, 8)),
    ...(await meko.search(`${business.name} facts prices hours`, AGENTS.reviewer, 6)),
  ]);
  const reply = await llm.complete({
    system: `You review marketing drafts for ${business.name} before they go out. Check them against the shared memory's facts and rules. If a mistake is the kind a writer could repeat, add one short general lesson for writers. Reply with JSON only.`,
    prompt: `${post.channel} draft:\n<draft>\n${draft}\n</draft>\n\nShared memory:\n${bullets(context)}\n\nJSON: {"ok":true|false,"problems":["..."],"lesson":"Lesson for writers: ..." or null}`,
  });
  return toReview(parseJson<Record<string, unknown>>(reply));
}

/** One week: plan, then write and review each post until it passes, saving lessons as they come. */
export async function runWeek(llm: LLM, meko: ContextStore, business: Business, goal: string, week: number, count = 3): Promise<WeekReport> {
  const { posts } = await plan(llm, meko, business, goal, count);
  const results: PostResult[] = [];
  const lessonsSaved: string[] = [];
  let rejections = 0;
  for (const p of posts) {
    let problems: string[] = [];
    let first: MemoryHit[] = [];
    let draft = '';
    let drafts = 0;
    let error: string | undefined;
    while (drafts < MAX_DRAFTS) {
      let r: Review;
      try {
        const w = await write(llm, meko, business, p, problems);
        if (!drafts) first = w.context;
        draft = w.draft;
        drafts++;
        r = await review(llm, meko, business, p, draft);
      } catch (e) {
        // One bad reply should not lose the whole week: keep what we have and move on.
        error = e instanceof Error ? e.message : String(e);
        break;
      }
      if (r.ok) {
        problems = [];
        break;
      }
      rejections++;
      problems = r.problems.length ? r.problems : ['The reviewer rejected the draft without saying why.'];
      // Lessons only come from rejections, and only when the team does not know them already.
      if (r.lesson && !lessonsSaved.includes(r.lesson) && !(await known(meko, r.lesson))) {
        await meko.add(r.lesson, AGENTS.reviewer);
        lessonsSaved.push(r.lesson);
      }
    }
    results.push({ plan: p, draft, drafts, problems, context: first, ...(error ? { error } : {}) });
  }
  return { week, goal, posts: results, rejections, lessonsSaved };
}

/** Read a planner reply strictly: only posts with a topic count. */
export function toPosts(raw: unknown): PlannedPost[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p): p is Record<string, unknown> => Boolean(p) && typeof p === 'object')
    .map((p) => ({ channel: str(p.channel) || 'Instagram', topic: str(p.topic), angle: str(p.angle) }))
    .filter((p) => p.topic);
}

/** Read a reviewer reply strictly: a draft passes only on ok === true, and a lesson must be a real lesson. */
export function toReview(r: Record<string, unknown>): Review {
  const problems = (Array.isArray(r.problems) ? r.problems : r.problems ? [r.problems] : []).map(str).filter(Boolean);
  const lesson = str(r.lesson);
  const real = lesson && !/^(none|null|n\/a)\.?$/i.test(lesson) && /^lesson\b/i.test(lesson);
  return { ok: r.ok === true, problems, lesson: real ? lesson : undefined };
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

/** True when shared memory already holds this lesson, word for word or very nearly. */
async function known(meko: ContextStore, lesson: string): Promise<boolean> {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  const hits = await meko.search(lesson, AGENTS.reviewer, 3);
  return hits.some((h) => norm(h.memory) === norm(lesson));
}

function dedupe(hits: MemoryHit[]): MemoryHit[] {
  const seen = new Set<string>();
  return hits.filter((h) => (seen.has(h.id) ? false : (seen.add(h.id), true)));
}
