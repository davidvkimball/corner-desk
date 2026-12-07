// A smoke test for a real setup: every Meko call Corner Desk makes, once, against a scratch
// datapack, plus one model call. Each step reports ok, warn (works but something looks off) or
// fail, so the first real run shows exactly which call differs.
import type { ContextStore } from './meko.ts';
import type { LLM } from './llm.ts';

export interface Step {
  name: string;
  status: 'ok' | 'warn' | 'fail' | 'skip';
  detail: string;
}

const MARK = 'Corner Desk check: the bakery is pickup only, no delivery.';

export async function runCheck(meko: ContextStore, llm?: LLM, opts: { tries?: number; waitMs?: number } = {}): Promise<Step[]> {
  const tries = opts.tries ?? 6;
  const waitMs = opts.waitMs ?? 1000;
  const steps: Step[] = [];
  const step = async (name: string, fn: () => Promise<Omit<Step, 'name'> | string>) => {
    try {
      const r = await fn();
      steps.push({ name, ...(typeof r === 'string' ? { status: 'ok' as const, detail: r } : r) });
    } catch (e) {
      steps.push({ name, status: 'fail', detail: e instanceof Error ? e.message : String(e) });
    }
    return steps.at(-1)!.status !== 'fail';
  };
  // Meko indexes in the background, so a search right after a write may come back empty: retry a few times.
  const eventually = async <T>(fn: () => Promise<T | undefined>): Promise<T | undefined> => {
    for (let i = 0; i < tries; i++) {
      const v = await fn();
      if (v !== undefined) return v;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, waitMs));
    }
    return undefined;
  };

  let memoryId = '';
  if (!(await step('add a memory (REST memories)', async () => `saved as ${(memoryId = await meko.add(MARK, 'reviewer'))}`))) return steps;

  await step('search memories (REST search, force_source memory)', async () => {
    const hit = await eventually(async () => (await meko.search('does the bakery deliver', 'writer', 5)).find((h) => h.memory.includes('pickup only')));
    if (!hit) return { status: 'warn', detail: `the memory did not come back within ${tries} tries; Meko may still be indexing, or search differs` };
    return `found it (agent "${hit.agentId}", score ${hit.score.toFixed(2)})${hit.id === memoryId ? '' : `; note: search id ${hit.id} differs from the saved id ${memoryId}`}`;
  });

  let conv = '';
  const skip = (name: string, why: string) => steps.push({ name, status: 'skip', detail: why });
  if (meko.conversation) {
    await step('create a conversation (MCP conversation_create)', async () => `id ${(conv = await meko.conversation!('reviewer', 'Corner Desk check', `corner-desk-check ${new Date().toISOString()}`))}`);
  }
  if (!conv) skip('record a decision, keep an artifact, promote', 'no conversation, so these were not tried');
  if (meko.turn && conv) {
    await step('record a decision (MCP conversation_add_message)', async () => {
      await meko.turn!(conv, 'reviewer', { input: 'check', output: 'ok', reasoning: 'Corner Desk setup check.' });
      return 'recorded';
    });
  }

  if (meko.pastTurns) {
    // Meko leaves the caller's own conversation out and indexes turns in the background, so an
    // empty result is fine here: this only checks that the call itself works.
    await step('search past conversations (REST search, force_source conversation)', async () => `ok, ${(await meko.pastTurns!('Corner Desk setup check', 'planner', 3, conv || undefined)).length} past turns found`);
  }
    if (meko.addKnowledge && meko.knowledge) {
    const ok = await step('upload the menu (MCP knowledgebase_upload_file)', async () => {
      const r = await meko.addKnowledge!({ filename: 'check-menu.md', content: '# Check menu\n\n## Pastries\n\n- Cardamom bun: $4.50\n' });
      return r && r.state ? `uploaded (state: ${r.state})` : 'uploaded';
    });
    if (ok) {
      await step('search the knowledge base (REST search, force_source knowledge_base)', async () => {
        const hit = await eventually(async () => (await meko.knowledge!('cardamom bun price', 'writer', 3)).find((h) => h.memory.includes('4.50')));
        return hit ? 'found the menu price' : { status: 'warn', detail: 'the menu did not come back; the upload may still be indexing (try again) or failed silently' };
      });
    }
  }

  if (meko.artifact && conv) {
    await step('keep an artifact (MCP artifact_put)', async () => `saved, sha256 ${(await meko.artifact!({ filename: 'check.md', content: '# Check\n', contentType: 'text/markdown' }, 'planner', conv)).slice(0, 12) || '(no hash returned)'}`);
  }

  if (meko.promote && conv && memoryId && meko.knowledge) {
    const promoted = await step('promote to collective memory (MCP memory_promote)', async () => {
      const r = await meko.promote!([memoryId], 'reviewer', conv);
      if (r.error) throw new Error(r.error);
      return r.promoted.includes(memoryId) ? 'promoted' : { status: 'warn', detail: `Meko promoted nothing (not found: ${memoryId}); the memory may not be this user's learning` };
    });
    if (promoted) {
      await step('find the promoted memory in the knowledge base', async () => {
        // Match this run's memory: the scratch datapack keeps the copies earlier runs promoted.
        const hit = await eventually(async () => (await meko.knowledge!('does the bakery deliver pickup only', 'writer', 8)).find((h) => h.collective && h.id === memoryId));
        return hit ? `found it, from agent "${hit.agentId}"` : { status: 'warn', detail: 'not found yet; it may be waiting for its embedding' };
      });
    }
  }

  if (llm) {
    await step('one model call (Anthropic API)', async () => {
      const reply = await llm.complete({ system: 'Reply with the single word ok.', prompt: 'Say ok.', maxTokens: 10 });
      return `replied "${reply.trim().slice(0, 40)}"`;
    });
  } else {
    steps.push({ name: 'one model call (Anthropic API)', status: 'skip', detail: 'ANTHROPIC_API_KEY is not set' });
  }
  return steps;
}
