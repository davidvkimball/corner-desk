// The one model call the agents need, behind an interface so tests and the
// offline demo can stand in for the API.
import Anthropic from '@anthropic-ai/sdk';

export interface LLM {
  complete(req: { system: string; prompt: string; maxTokens?: number }): Promise<string>;
  /** Tokens used so far, as the API reported them. Stand-ins leave it out and get an estimate. */
  usage?: { input: number; output: number };
}

/** Tokens a week of model calls used: real counts from the API, or an estimate (characters / 4). */
export interface TokenCount {
  input: number;
  output: number;
  calls: number;
  estimated: boolean;
}

/** Rough tokens for text when the API did not report them (about 4 characters a token in English). */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

/** Wrap a model so every call is counted. */
export function metered(llm: LLM): { llm: LLM; count: TokenCount } {
  const count: TokenCount = { input: 0, output: 0, calls: 0, estimated: !llm.usage };
  return {
    count,
    llm: {
      async complete(req) {
        const before = llm.usage ? { ...llm.usage } : undefined;
        const reply = await llm.complete(req);
        count.calls++;
        if (before && llm.usage) {
          count.input += llm.usage.input - before.input;
          count.output += llm.usage.output - before.output;
        } else {
          count.input += estimateTokens(req.system + req.prompt);
          count.output += estimateTokens(reply);
          count.estimated = true;
        }
        return reply;
      },
    },
  };
}

export const DEFAULT_MODEL = 'claude-sonnet-5-5';

/** Extra output tokens on every call, for the thinking the model may do before its answer. */
export const THINKING_HEADROOM = 2048;

export class ClaudeLLM implements LLM {
  private client: Anthropic;
  private model: string;
  usage = { input: 0, output: 0 };

  constructor(opts: { apiKey?: string; model?: string } = {}) {
    this.client = new Anthropic({ apiKey: opts.apiKey ?? process.env.ANTHROPIC_API_KEY });
    this.model = opts.model ?? process.env.CLAUDE_MODEL ?? DEFAULT_MODEL;
  }

  async complete(req: { system: string; prompt: string; maxTokens?: number }): Promise<string> {
    const msg = await this.client.messages.create({
      model: this.model,
      // The model can think before it answers, and thinking counts against max_tokens: without this
      // headroom a 300-token answer (the edit lesson) came back cut off mid-JSON and was dropped.
      max_tokens: (req.maxTokens ?? 1200) + THINKING_HEADROOM,
      system: req.system,
      messages: [{ role: 'user', content: req.prompt }],
    });
    this.usage.input += msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
    this.usage.output += msg.usage.output_tokens;
    return msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  }
}

/** Pull the first JSON object out of a model reply (it may wrap it in prose or a code fence). */
export function parseJson<T>(text: string): T {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error(`Expected JSON from the model, got: ${text.slice(0, 200)}`);
  return JSON.parse(text.slice(start, end + 1)) as T;
}
