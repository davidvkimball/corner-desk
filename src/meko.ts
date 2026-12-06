// Meko is the team's shared context layer: every agent writes what it learns
// and searches before it acts. Two clients with one interface:
// - HttpMeko talks to a local Meko server (`meko start`) over its REST API.
// - MemoryMeko is an in-memory stand-in for tests and the offline demo.

export interface MemoryHit {
  id: string;
  memory: string;
  score: number;
  agentId: string;
}

export interface ContextStore {
  /** Save one memory, attributed to the agent that learned it. */
  add(text: string, agentId: string): Promise<string>;
  /** Memories from every agent, most relevant first. */
  search(query: string, agentId: string, limit?: number): Promise<MemoryHit[]>;
}

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/**
 * REST client for Meko local (docs: src/meko/docs/api.md in github.com/yugabyte/meko).
 * Routes: GET/POST /api/v1/datapacks, POST /api/v1/datapacks/:id/memories {text, agent_id},
 * POST /api/v1/datapacks/:id/search {query, limit, agent_id, force_source}. Auth: Bearer `meko token`.
 * Replies come wrapped as {data} or {error: {code, message}} (see internal/rest in the Meko repo).
 */
export class HttpMeko implements ContextStore {
  private datapackId: string | undefined;
  private opts: { baseUrl?: string; token?: string; datapack: string; fetch?: Fetch };

  constructor(opts: { baseUrl?: string; token?: string; datapack: string; fetch?: Fetch }) {
    this.opts = opts;
  }

  private get base(): string {
    return (this.opts.baseUrl ?? 'http://127.0.0.1:7777').replace(/\/$/, '');
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const f: Fetch = this.opts.fetch ?? (globalThis.fetch as unknown as Fetch);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.opts.token) headers.Authorization = `Bearer ${this.opts.token}`;
    let res: Awaited<ReturnType<Fetch>>;
    try {
      res = await f(`${this.base}/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) {
      const why = e instanceof Error ? ((e.cause as Error | undefined)?.message ?? e.message) : String(e);
      throw new Error(`Cannot reach Meko at ${this.base} (${why}). Start it with \`meko start\`, and set MEKO_URL if it chose another port.`);
    }
    const text = await res.text();
    // Meko's REST replies are an envelope, {data} or {error: {code, message}}.
    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : undefined;
    } catch {
      parsed = undefined;
    }
    const envelope = parsed && typeof parsed === 'object' && !Array.isArray(parsed) && ('data' in parsed || 'error' in parsed) ? (parsed as { data?: unknown; error?: { code?: string; message?: string } | null }) : undefined;
    if (!res.ok || envelope?.error) {
      const why = envelope?.error ? `${envelope.error.code ?? ''} ${envelope.error.message ?? ''}`.trim() : text.slice(0, 300);
      throw new Error(`Meko ${method} ${path} failed (${res.status}): ${why}`);
    }
    return (envelope ? envelope.data : parsed) as T;
  }

  /** Find the team's datapack by name, or make it. */
  async datapack(): Promise<string> {
    if (this.datapackId) return this.datapackId;
    const list = await this.call<unknown>('GET', '/datapacks');
    const rows = (Array.isArray(list) ? list : ((list as { datapacks?: unknown[] }).datapacks ?? [])) as Record<string, string>[];
    const found = rows.find((r) => (r.datapack_name ?? r.name) === this.opts.datapack);
    if (found) {
      this.datapackId = found.datapack_id ?? found.id;
    } else {
      const made = await this.call<Record<string, string>>('POST', '/datapacks', { name: this.opts.datapack });
      this.datapackId = made.datapack_id ?? made.id;
    }
    if (!this.datapackId) throw new Error('Meko did not return a datapack id.');
    return this.datapackId;
  }

  async add(text: string, agentId: string): Promise<string> {
    const id = await this.datapack();
    const r = await this.call<{ results?: { id: string }[] }>('POST', `/datapacks/${id}/memories`, { text, agent_id: agentId });
    return r.results?.[0]?.id ?? '';
  }

  async search(query: string, agentId: string, limit = 8): Promise<MemoryHit[]> {
    const id = await this.datapack();
    const r = await this.call<{ results?: { memory?: { id: string; memory: string; score?: number; agent_id?: string }[] | null } }>(
      'POST',
      `/datapacks/${id}/search`,
      { query, limit, agent_id: agentId, force_source: 'memory' },
    );
    return (r.results?.memory ?? []).map((m) => ({ id: m.id, memory: m.memory, score: m.score ?? 0, agentId: m.agent_id ?? '' }));
  }
}

/** In-memory stand-in: word-overlap relevance, good enough for tests and the offline demo. */
export class MemoryMeko implements ContextStore {
  readonly memories: { id: string; memory: string; agentId: string }[] = [];
  readonly log: { op: 'add' | 'search'; agentId: string; text: string }[] = [];

  async add(text: string, agentId: string): Promise<string> {
    const id = `m${this.memories.length + 1}`;
    this.memories.push({ id, memory: text, agentId });
    this.log.push({ op: 'add', agentId, text });
    return id;
  }

  async search(query: string, agentId: string, limit = 8): Promise<MemoryHit[]> {
    this.log.push({ op: 'search', agentId, text: query });
    const q = words(query);
    return this.memories
      .map((m) => {
        const w = words(m.memory);
        const overlap = [...q].filter((x) => w.has(x)).length;
        return { ...m, score: q.size ? overlap / q.size : 0 };
      })
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'to', 'of', 'for', 'in', 'on', 'is', 'it', 'with', 'this', 'that', 'our', 'we', 'at', 'be', 'by']);
function words(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}
