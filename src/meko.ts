// Meko is the team's shared context layer: every agent writes what it learns
// and searches before it acts. Two clients with one interface:
// - HttpMeko talks to a local Meko server (`meko start`) over its REST API.
// - MemoryMeko is an in-memory stand-in for tests and the offline demo.

export interface MemoryHit {
  id: string;
  memory: string;
  score: number;
  agentId: string;
  /** A memory promoted to the datapack's collective memory: it now comes from the knowledge base. */
  collective?: boolean;
}

export interface Turn {
  input: string;
  output: string;
  reasoning?: string;
}

/** Meko's own estimate of the context its searches sent, and the tokens that saved against sending the whole knowledge base. */
export interface ContextSavings {
  searches: number;
  sent: number;
  saved: number;
}

type TokenSavingsReply = { tokens_saved?: number | null; knowledge_base?: { tokens_sent?: number } | null; memory?: { tokens_sent?: number } | null; conversation?: { tokens_sent?: number } | null };

/** Add one search's token_savings (context_search's reply, which POST /search returns too) to a running total. */
export function addSavings(total: ContextSavings, t: TokenSavingsReply | null | undefined): void {
  total.searches++;
  if (!t) return;
  total.sent += (t.knowledge_base?.tokens_sent ?? 0) + (t.memory?.tokens_sent ?? 0) + (t.conversation?.tokens_sent ?? 0);
  total.saved += t.tokens_saved ?? 0;
}

export interface ContextStore {
  /** Running total of Meko's token-savings report over every search so far, when the store gives one. */
  savings?: ContextSavings;
  /** Save one memory, attributed to the agent that learned it (and the conversation it came from). */
  add(text: string, agentId: string, conversationId?: string): Promise<string>;
  /** Memories from every agent, most relevant first. */
  search(query: string, agentId: string, limit?: number, conversationId?: string): Promise<MemoryHit[]>;
  /** Start a conversation for one agent's run, so Meko keeps each of its decisions with the searches behind it. */
  conversation?(agentId: string, title: string, sessionId: string): Promise<string>;
  /** Record one decision (a turn) in that conversation. Record it after the memories it saved. */
  turn?(conversationId: string, agentId: string, turn: Turn): Promise<void>;
  /** Put a document (the owner's menu) in the datapack's knowledge base. Same bytes twice are kept once. */
  addKnowledge?(file: { filename: string; content: string }): Promise<{ state?: string; message?: string } | void>;
  /** Knowledge-base passages, most relevant first, as hits from agent "knowledge". */
  knowledge?(query: string, agentId: string, limit?: number, conversationId?: string): Promise<MemoryHit[]>;
  /**
   * Promote proven memories to the datapack's collective memory (Meko's memory_promote). They leave
   * memory search and are found in the knowledge base instead; it can't be undone. Returns the ids
   * promoted, and an error when Meko stopped partway (the ids it promoted before that still count).
   */
  promote?(ids: string[], agentId: string, conversationId: string): Promise<{ promoted: string[]; error?: string }>;
  /** The datapack's page in Meko's web UI (same address as the API); tabs and conversations hang off it. */
  uiUrl?(): Promise<string>;
  /** Past decisions: turns from earlier conversations near the query (Meko's conversation search; the caller's own conversation is left out). */
  pastTurns?(query: string, agentId: string, limit?: number, conversationId?: string): Promise<MemoryHit[]>;
  /** Keep a file in the datapack (each week's posts); returns its SHA-256. */
  artifact?(file: { filename: string; content: string; contentType: string }, agentId: string, conversationId: string): Promise<string>;
}

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/**
 * REST client for Meko local (docs: src/meko/docs/api.md in github.com/yugabyte/meko).
 * Routes: GET/POST /api/v1/datapacks, POST /api/v1/datapacks/:id/memories {text, agent_id},
 * POST /api/v1/datapacks/:id/search {query, limit, agent_id, force_source}. Auth: Bearer `meko token`.
 * Replies come wrapped as {data} or {error: {code, message}} (see internal/rest in the Meko repo).
 */
export class HttpMeko implements ContextStore {
  readonly savings: ContextSavings = { searches: 0, sent: 0, saved: 0 };
  private datapackId: string | undefined;
  private opts: { baseUrl?: string; token?: string; datapack: string; fetch?: Fetch; knowledgeDir?: string };

  constructor(opts: { baseUrl?: string; token?: string; datapack: string; fetch?: Fetch; knowledgeDir?: string }) {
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

  /**
   * Meko serves its web UI at the API's own address (internal/server: every GET no other route
   * takes), with pages at /datapacks/<id>/<tab>[/<item>] (web_ui/src/lib/route.ts). Browsers on
   * this computer need no token; the UI must be on (meko ui start).
   */
  async uiUrl(): Promise<string> {
    return `${this.base}/datapacks/${encodeURIComponent(await this.datapack())}`;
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

  async add(text: string, agentId: string, conversationId?: string): Promise<string> {
    const id = await this.datapack();
    const r = await this.call<{ results?: { id: string }[] }>('POST', `/datapacks/${id}/memories`, { text, agent_id: agentId, ...(conversationId ? { conversation_id: conversationId } : {}) });
    return r.results?.[0]?.id ?? '';
  }

  async search(query: string, agentId: string, limit = 8, conversationId?: string): Promise<MemoryHit[]> {
    const id = await this.datapack();
    const r = await this.call<{ results?: { memory?: { id: string; memory: string; score?: number; agent_id?: string }[] | null }; token_savings?: TokenSavingsReply }>(
      'POST',
      `/datapacks/${id}/search`,
      { query, limit, agent_id: agentId, force_source: 'memory', ...(conversationId ? { conversation_id: conversationId } : {}) },
    );
    addSavings(this.savings, r.token_savings);
    return (r.results?.memory ?? []).map((m) => ({ id: m.id, memory: m.memory, score: m.score ?? 0, agentId: m.agent_id ?? '' }));
  }

  // Conversations are MCP tools in Meko (REST has no route to create one). Meko serves /mcp
  // stateless with JSON replies, so one JSON-RPC POST per tool call is enough.
  private rpc = 0;

  private async tool<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const f: Fetch = this.opts.fetch ?? (globalThis.fetch as unknown as Fetch);
    const headers: Record<string, string> = { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json', 'MCP-Protocol-Version': '2025-06-18' };
    if (this.opts.token) headers.Authorization = `Bearer ${this.opts.token}`;
    let res: Awaited<ReturnType<Fetch>>;
    try {
      res = await f(`${this.base}/mcp`, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: ++this.rpc, method: 'tools/call', params: { name, arguments: args } }) });
    } catch (e) {
      throw new Error(`Cannot reach Meko at ${this.base} (${e instanceof Error ? e.message : String(e)}). Start it with \`meko start\`.`);
    }
    const text = await res.text();
    let msg: { result?: { content?: { type: string; text?: string }[]; isError?: boolean }; error?: { message?: string } } = {};
    try {
      msg = JSON.parse(text);
    } catch {
      throw new Error(`Meko ${name} failed (${res.status}): ${text.slice(0, 300)}`);
    }
    const body = msg.result?.content?.find((c) => c.type === 'text')?.text ?? '';
    let out: unknown = body;
    try {
      out = JSON.parse(body);
    } catch {
      // A few tools reply in plain text.
    }
    const err = out && typeof out === 'object' && 'error' in out ? (out as { error: string; detail?: string }) : undefined;
    // A few of Meko's legacy paths reply in plain text: "Error: ...".
    if (!res.ok || msg.error || msg.result?.isError || err || /^Error:/.test(body)) {
      throw Object.assign(new Error(`Meko ${name} failed (${res.status}): ${msg.error?.message ?? (err ? `${err.error} ${err.detail ?? ''}`.trim() : body.slice(0, 300))}`), { reply: out });
    }
    return out as T;
  }

  async conversation(agentId: string, title: string, sessionId: string): Promise<string> {
    const datapack_id = await this.datapack();
    const r = await this.tool<{ id?: string }>('conversation_create', { agent_id: agentId, title, session_id: sessionId, datapack_id });
    if (!r.id) throw new Error('Meko did not return a conversation id.');
    return r.id;
  }

  /**
   * Meko local reads a knowledge file from a path on this machine (knowledgebase_upload_file), so
   * the document is written under .corner-desk/knowledge first. Needs MEKO_TOKEN and a Meko that
   * runs on this computer as the same user. Indexing runs in the background.
   */
  /**
   * Meko files every knowledge-base call under a conversation that conversation_create returned
   * (knowledgebase_upload_file and knowledgebase_delete_document require conversation_id). The
   * owner's uploads get one conversation per process, made on first use, so they show up in the
   * owner's decision trace instead of pointing at a conversation that does not exist.
   */
  private ownerConversation?: Promise<string>;
  private async ownerConversationId(): Promise<string> {
    this.ownerConversation ??= this.conversation('owner', 'Owner: the menu in the knowledge base', 'corner-desk-owner').catch((e) => {
      this.ownerConversation = undefined;
      throw e;
    });
    return this.ownerConversation;
  }

  async addKnowledge(file: { filename: string; content: string }): Promise<{ state?: string; message?: string }> {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { join, resolve } = await import('node:path');
    // One folder per datapack, so two businesses run from the same folder never share a file Meko reads.
    const dir = resolve(this.opts.knowledgeDir ?? join('.corner-desk/knowledge', this.opts.datapack.replace(/[^\w.-]/g, '_')));
    mkdirSync(dir, { recursive: true });
    const path = join(dir, file.filename.replace(/[^\w.-]/g, '_'));
    writeFileSync(path, file.content);
    const datapack_id = await this.datapack();
    const conversation_id = await this.ownerConversationId();
    // The reply is the file's status (wire.UploadedFile): state is usually "indexing", "failed" on a bad file.
    const r = await this.tool<{ state?: string; message?: string }>('knowledgebase_upload_file', { path, conversation_id, agent_id: 'owner', datapack_id });
    if (r && typeof r === 'object' && r.state === 'failed') throw new Error(`Meko could not index ${file.filename}: ${r.message ?? 'failed'}`);
    // Only once the new copy is searchable, so the team is never left without a menu. While it is
    // still indexing, the next run (same bytes, already uploaded and completed) does the cleanup.
    if (r && typeof r === 'object' && r.state === 'completed') await this.dropOlderCopies(datapack_id, conversation_id, path.slice(dir.length + 1), file.content);
    return r && typeof r === 'object' ? { state: r.state, message: r.message } : {};
  }

  /**
   * Meko keys knowledge files by content, not by name, so an edited menu.md is a second document
   * and the old prices would stay searchable. After the new copy is accepted, delete every other
   * file with the same name (GET .../knowledge-bases/documents lists them with their SHA-256 as
   * document_checksum; knowledgebase_delete_document removes one). Best effort: a file still
   * being indexed can't be deleted yet, and the next run tries again.
   */
  private async dropOlderCopies(datapackId: string, conversationId: string, filename: string, content: string): Promise<number> {
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha256').update(content).digest('hex');
    let dropped = 0;
    try {
      const list = await this.call<{ items?: { id: string; filename?: string; document_checksum?: string }[] | null }>('GET', `/datapacks/${datapackId}/knowledge-bases/documents?page_size=200`);
      for (const doc of list?.items ?? []) {
        if (doc.filename !== filename || !doc.document_checksum || doc.document_checksum === hash) continue;
        try {
          await this.tool('knowledgebase_delete_document', { document_id: doc.id, conversation_id: conversationId, datapack_id: datapackId });
          dropped++;
        } catch (e) {
          console.warn(`Could not remove an older ${filename} from Meko (it may still be indexing; the next run retries): ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    } catch (e) {
      console.warn(`Could not list Meko's knowledge files to remove an older ${filename}: ${e instanceof Error ? e.message : String(e)}`);
    }
    return dropped;
  }

  async knowledge(query: string, agentId: string, limit = 3, conversationId?: string): Promise<MemoryHit[]> {
    const id = await this.datapack();
    const r = await this.call<{ results?: { knowledge_base?: { id: string; chunk_text: string; rerank_score?: number; distance?: number; metadata_filters?: { source?: string; agent_id?: string; memory_id?: string } | null }[] | null }; token_savings?: TokenSavingsReply }>(
      'POST',
      `/datapacks/${id}/search`,
      { query, limit, agent_id: agentId, force_source: 'knowledge_base', ...(conversationId ? { conversation_id: conversationId } : {}) },
    );
    addSavings(this.savings, r.token_savings);
    // A promoted memory comes back as a chunk with metadata_filters {source: "memory", agent_id, memory_id}.
    return (r.results?.knowledge_base ?? []).slice(0, limit).map((k) => {
      const m = k.metadata_filters;
      const score = k.rerank_score ?? 1 - (k.distance ?? 1);
      return m?.source === 'memory' && m.memory_id ? { id: m.memory_id, memory: k.chunk_text, score, agentId: m.agent_id || 'collective', collective: true } : { id: `kb:${k.id}`, memory: k.chunk_text, score, agentId: 'knowledge' };
    });
  }

  async artifact(file: { filename: string; content: string; contentType: string }, agentId: string, conversationId: string): Promise<string> {
    const datapack_id = await this.datapack();
    const r = await this.tool<{ content_hash?: string }>('artifact_put', {
      filename: file.filename,
      content_base64: Buffer.from(file.content, 'utf8').toString('base64'),
      content_type: file.contentType,
      conversation_id: conversationId,
      agent_id: agentId,
      datapack_id,
    });
    return r.content_hash ?? '';
  }

  async pastTurns(query: string, agentId: string, limit = 3, conversationId?: string): Promise<MemoryHit[]> {
    const id = await this.datapack();
    const r = await this.call<{ results?: { conversation?: { hits?: { content: string; distance?: number; conversation_id: string; message_id: string }[] | null; thread?: { content: string; conversation_id: string; message_id: string }[] | null } | null }; token_savings?: TokenSavingsReply }>(
      'POST',
      `/datapacks/${id}/search`,
      { query, limit, agent_id: agentId, force_source: 'conversation', ...(conversationId ? { conversation_id: conversationId } : {}) },
    );
    addSavings(this.savings, r.token_savings);
    // Hits are 1 KB chunks of past turns (prompt then reply); the thread carries whole turns. Return
    // the whole turn for each hit when the thread has it, nearest first, one per turn.
    const conv = r.results?.conversation;
    const whole = new Map((conv?.thread ?? []).map((t) => [`${t.conversation_id}:${t.message_id}`, t.content]));
    const seen = new Set<string>();
    const out: MemoryHit[] = [];
    for (const h of conv?.hits ?? []) {
      const key = `${h.conversation_id}:${h.message_id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id: `conv:${key}`, memory: whole.get(key) ?? h.content, score: 1 - (h.distance ?? 1), agentId: 'past decision' });
      if (out.length >= limit) break;
    }
    return out;
  }

  async promote(ids: string[], agentId: string, conversationId: string): Promise<{ promoted: string[]; error?: string }> {
    if (!ids.length) return { promoted: [] };
    const datapack_id = await this.datapack();
    try {
      const r = await this.tool<{ inserted_ids?: string[] }>('memory_promote', { memory_ids: ids, agent_id: agentId, conversation_id: conversationId, datapack_id });
      return { promoted: r.inserted_ids ?? [] };
    } catch (e) {
      // A partial failure still reports what it promoted (memory_promote's error carries inserted_ids,
      // possibly under "done"); those memories have left memory search for good, so keep them.
      const reply = (e as { reply?: unknown }).reply as { inserted_ids?: unknown; done?: { inserted_ids?: unknown } } | undefined;
      const done = reply && typeof reply === 'object' ? (reply.inserted_ids ?? reply.done?.inserted_ids) : undefined;
      return { promoted: Array.isArray(done) ? done.filter((x): x is string => typeof x === 'string') : [], error: e instanceof Error ? e.message : String(e) };
    }
  }

  async turn(conversationId: string, agentId: string, turn: Turn): Promise<void> {
    const datapack_id = await this.datapack();
    await this.tool('conversation_add_message', { conversation_id: conversationId, agent_id: agentId, input: turn.input, output: turn.output, ...(turn.reasoning ? { reasoning: turn.reasoning } : {}), datapack_id });
  }
}

/** In-memory stand-in: word-overlap relevance, good enough for tests and the offline demo. */
export class MemoryMeko implements ContextStore {
  readonly savings: ContextSavings = { searches: 0, sent: 0, saved: 0 };
  /** Meko's estimate, as wire.Savings computes it: 200 tokens a memory, 1000 a knowledge chunk, against the whole knowledge base (or 10 chunks). */
  private save(memories: number, chunks: number) {
    const sent = memories * 200 + chunks * 1000;
    addSavings(this.savings, sent ? { memory: memories ? { tokens_sent: memories * 200 } : null, knowledge_base: chunks ? { tokens_sent: chunks * 1000 } : null, tokens_saved: Math.max(0, (this.passages.length || 10) * 1000 - sent) } : {});
  }
  readonly memories: { id: string; memory: string; agentId: string }[] = [];
  readonly log: { op: 'add' | 'search' | 'turn'; agentId: string; text: string; conversationId?: string }[] = [];
  readonly conversations: { id: string; agentId: string; title: string; turns: Turn[] }[] = [];
  readonly artifacts: { filename: string; content: string; agentId: string; conversationId: string }[] = [];
  /** Knowledge passages: one per Markdown section, as Meko chunks a .md file. */
  readonly passages: { id: string; text: string; file: string; agentId?: string }[] = [];

  async promote(ids: string[], _agentId: string, _conversationId: string): Promise<{ promoted: string[]; error?: string }> {
    const done: string[] = [];
    for (const id of ids) {
      const i = this.memories.findIndex((m) => m.id === id);
      if (i === -1) continue;
      const [m] = this.memories.splice(i, 1);
      this.passages.push({ id: m.id, text: m.memory, file: '', agentId: m.agentId });
      done.push(id);
    }
    return { promoted: done };
  }

  async addKnowledge(file: { filename: string; content: string }): Promise<void> {
    if (this.passages.some((p) => p.file === file.filename)) return;
    const title = /^# (.*)$/m.exec(file.content)?.[1] ?? file.filename;
    const sections = file.content.split(/^## /m).slice(1);
    for (const sec of sections.length ? sections : [file.content]) {
      this.passages.push({ id: `kb${this.passages.length + 1}`, text: `Document: ${title}. Section: ${sec.trim()}`, file: file.filename });
    }
  }

  async knowledge(query: string, agentId: string, limit = 3, conversationId?: string): Promise<MemoryHit[]> {
    this.log.push({ op: 'search', agentId, text: `knowledge: ${query}`, conversationId });
    const q = words(query);
    const hits = this.passages
      .map((p) => ({ id: p.id, memory: p.text, agentId: p.agentId ?? 'knowledge', ...(p.agentId ? { collective: true } : {}), score: [...q].filter((x) => words(p.text).has(x)).length / (q.size || 1) }))
      .filter((p) => p.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    this.save(0, hits.length);
    return hits;
  }

  async artifact(file: { filename: string; content: string; contentType: string }, agentId: string, conversationId: string): Promise<string> {
    this.artifacts.push({ filename: file.filename, content: file.content, agentId, conversationId });
    return `a${this.artifacts.length}`;
  }

  async pastTurns(query: string, agentId: string, limit = 3, conversationId?: string): Promise<MemoryHit[]> {
    this.log.push({ op: 'search', agentId, text: `conversations: ${query}`, conversationId });
    const q = words(query);
    return this.conversations
      .filter((c) => c.id !== conversationId)
      .flatMap((c) => c.turns.map((t, i) => ({ id: `conv:${c.id}:${i}`, memory: `${t.input}\n\n${t.output}`.trim(), agentId: 'past decision', score: [...q].filter((x) => words(`${t.input} ${t.output}`).has(x)).length / (q.size || 1) })))
      .filter((h) => h.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  async conversation(agentId: string, title: string): Promise<string> {
    const id = `c${this.conversations.length + 1}`;
    this.conversations.push({ id, agentId, title, turns: [] });
    return id;
  }

  async turn(conversationId: string, _agentId: string, turn: Turn): Promise<void> {
    const c = this.conversations.find((x) => x.id === conversationId);
    if (!c) throw new Error(`No conversation ${conversationId}`);
    c.turns.push(turn);
    this.log.push({ op: 'turn', agentId: _agentId, text: turn.reasoning ?? '', conversationId });
  }

  async add(text: string, agentId: string, conversationId?: string): Promise<string> {
    const id = `m${this.memories.length + 1}`;
    this.memories.push({ id, memory: text, agentId });
    this.log.push({ op: 'add', agentId, text, conversationId });
    return id;
  }

  async search(query: string, agentId: string, limit = 8, conversationId?: string): Promise<MemoryHit[]> {
    this.log.push({ op: 'search', agentId, text: query, conversationId });
    const q = words(query);
    const hits = this.memories
      .map((m) => {
        const w = words(m.memory);
        const overlap = [...q].filter((x) => w.has(x)).length;
        return { ...m, score: q.size ? overlap / q.size : 0 };
      })
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    this.save(hits.length, 0);
    return hits;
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
