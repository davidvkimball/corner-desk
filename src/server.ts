// A small dashboard for the team: run a week, record a result, and watch the
// lessons and the rejection count. No framework: node:http and one HTML page.
//
//   pnpm start            # real: needs MEKO_TOKEN and ANTHROPIC_API_KEY (see README)
//   pnpm start:demo       # offline: in-memory Meko and the scripted model
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { MemoryMeko, type ContextStore } from './meko.ts';
import type { LLM } from './llm.ts';
import { AGENTS, findPost, learnFromEdit, recordCustomer, recordResult, runWeek, teachBusiness, type Business, type PlannedPost, type WeekReport } from './team.ts';

export interface TeamState {
  business: Business;
  weeks: WeekReport[];
  results: { topic: string; outcome: string }[];
  customers: string[];
  lessons: { text: string; agent: string; collective?: boolean }[];
  /** The datapack's page in Meko's web UI, when the store is a real Meko. */
  mekoUi?: string;
  /** The next campaign cycle number, counting real runs made before this dashboard started. */
  nextWeek?: number;
}

export function createApp(deps: { meko: ContextStore; llm: LLM; business: Business; page?: string; weeksBefore?: number; onWeek?: (report: WeekReport) => void }): Server {
  const state: TeamState = { business: deps.business, weeks: [], results: [], customers: [], lessons: [], nextWeek: (deps.weeksBefore ?? 0) + 1 };
  const page = deps.page ?? readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  let busy = false;
  let taught = false;

  const json = (res: import('node:http').ServerResponse, status: number, data: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
  };

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      // Every route: only a local Host, so a rebound DNS name cannot read the dashboard either.
      if (!isLocal(req.headers.host)) return json(res, 403, { error: 'Local requests only.' });
      if (req.method === 'POST') {
        // Local tool, but a web page in the same browser could still post here: insist on
        // JSON (which forces a CORS preflight) and on a local Host and Origin.
        if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'Send JSON.' });
        if (!isLocal(req.headers.host) || (req.headers.origin !== undefined && !isLocal(originHost(req.headers.origin)))) return json(res, 403, { error: 'Local requests only.' });
      }
      if (req.method === 'GET' && url.pathname === '/') {
        // The current state goes into the page, so it renders at once (escaped so it cannot close the script tag).
        const inline = JSON.stringify(state).replace(/</g, '\\u003c');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page.replace('/*STATE*/null', () => inline));
      } else if (req.method === 'GET' && /^\/fonts\/[a-z0-9-]+\.woff2$/.test(url.pathname)) {
        // The dashboard's two typefaces (Bricolage Grotesque and IBM Plex Mono, OFL), self-hosted.
        try {
          res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=31536000, immutable' }).end(readFileSync(new URL(`../public${url.pathname}`, import.meta.url)));
        } catch {
          res.writeHead(404).end();
        }
      } else if (req.method === 'GET' && url.pathname === '/vendor/motion-mini.js') {
        // Motion's mini animate (MIT), bundled by scripts/vendor.ts: the dashboard's print choreography.
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=86400' }).end(readFileSync(new URL('../public/vendor/motion-mini.js', import.meta.url)));
      } else if (req.method === 'GET' && url.pathname === '/api/state') {
        json(res, 200, state);
      } else if (req.method === 'POST' && url.pathname === '/api/week') {
        if (busy) return json(res, 409, { error: 'A campaign cycle is already running.' });
        busy = true;
        try {
          const { goal } = (await body(req)) as { goal?: string };
          if (!taught) {
            await teachBusiness(deps.meko, deps.business);
            taught = true;
            if (deps.meko.uiUrl) state.mekoUi = await deps.meko.uiUrl().catch(() => undefined);
          }
          const report = await runWeek(deps.llm, deps.meko, deps.business, (goal ?? '').trim() || 'bring in new customers this week', (deps.weeksBefore ?? 0) + state.weeks.length + 1);
          // Offline, nobody can open Meko's web UI, so the dashboard shows each agent's decision trace itself.
          if (deps.meko instanceof MemoryMeko && report.conversations) {
            const meko = deps.meko;
            report.trace = Object.entries(report.conversations).map(([agent, id]) => ({ agent, reasoning: (meko.conversations.find((c) => c.id === id)?.turns ?? []).map((t) => t.reasoning ?? '').filter(Boolean) }));
          }
          state.weeks.push(report);
          state.nextWeek = report.week + 1;
          deps.onWeek?.(report);
          for (const l of report.lessonsSaved) state.lessons.push({ text: l, agent: AGENTS.reviewer });
          for (const l of report.promoted ?? []) {
            const known = state.lessons.find((x) => x.text === l);
            if (known) known.collective = true;
            else state.lessons.push({ text: l, agent: AGENTS.reviewer, collective: true });
          }
          json(res, 200, state);
        } finally {
          busy = false;
        }
      } else if (req.method === 'POST' && url.pathname === '/api/result') {
        const { topic, outcome } = (await body(req)) as { topic?: string; outcome?: string };
        const last = state.weeks.at(-1);
        const post: PlannedPost | undefined = typeof topic === 'string' ? findPost((last?.posts ?? []).map((p) => p.plan), topic) : undefined;
        if (!post || !outcome?.trim()) return json(res, 400, { error: `Pick one post from the latest cycle (a word from its topic is enough) and say how it did. Topics: ${(last?.posts ?? []).map((p) => p.plan.topic).join('; ') || 'none yet'}` });
        await recordResult(deps.meko, post, outcome.trim());
        state.results.push({ topic: post.topic, outcome: outcome.trim() });
        json(res, 200, state);
      } else if (req.method === 'POST' && url.pathname === '/api/edit') {
        // The owner's own version of a post from the latest week; what they changed becomes a lesson in Meko.
        // Posts are picked by their place in the week: two posts can share a topic.
        const { index, text } = ((await body(req)) ?? {}) as { index?: unknown; text?: unknown };
        const last = state.weeks.at(-1);
        const post = Number.isInteger(index) ? last?.posts[index as number] : undefined;
        if (!post || typeof text !== 'string' || !text.trim()) return json(res, 400, { error: 'Pick a post from the latest cycle and paste your version.' });
        const mine = text.trim();
        if (mine.length > 3000) return json(res, 400, { error: 'Keep your version under 3,000 characters.' });
        if (mine === post.draft.trim()) return json(res, 200, { ...state, learned: null });
        if (busy) return json(res, 409, { error: 'A campaign cycle is running. Try again when it is done.' });
        busy = true;
        try {
          // The owner's version is kept even if learning from it fails.
          const firstEdit = !post.editedByOwner;
          post.original ??= post.draft;
          post.draft = mine;
          post.editedByOwner = true;
          let lesson: string | undefined;
          let learnError: string | undefined;
          // Learn once per post, from the team's own draft: a second edit is the owner changing
          // their mind, not a new habit, and would leave two lessons that disagree.
          if (firstEdit) {
            try {
              lesson = await learnFromEdit(deps.llm, deps.meko, deps.business, post.plan, post.original, mine);
            } catch (e) {
              learnError = e instanceof Error ? e.message : String(e);
            }
          }
          if (lesson) state.lessons.push({ text: lesson, agent: AGENTS.owner });
          json(res, 200, { ...state, learned: lesson ?? null, ...(learnError ? { learnError } : {}) });
        } finally {
          busy = false;
        }
      } else if (req.method === 'POST' && url.pathname === '/api/customer') {
        const { text } = ((await body(req)) ?? {}) as { text?: unknown };
        if (typeof text !== 'string' || !text.trim()) return json(res, 400, { error: 'Paste what the customer said.' });
        await recordCustomer(deps.meko, text);
        state.customers.push(text.trim().replace(/\s+/g, ' ').slice(0, 500));
        json(res, 200, state);
      } else {
        json(res, 404, { error: 'Not found' });
      }
    } catch (e) {
      json(res, e instanceof BadRequest ? 400 : 500, { error: e instanceof Error ? e.message : String(e) });
    }
  });
}

async function body(req: IncomingMessage): Promise<unknown> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error('Request too large.');
  }
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw new BadRequest('That request body is not valid JSON.');
  }
}

class BadRequest extends Error {}

const originHost = (origin: string) => {
  try {
    return new URL(origin).host;
  } catch {
    return '';
  }
};

const isLocal = (host: string | undefined) => /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host ?? '');
