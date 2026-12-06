// The one model call the agents need, behind an interface so tests and the
// offline demo can stand in for the API.
import Anthropic from '@anthropic-ai/sdk';

export interface LLM {
  complete(req: { system: string; prompt: string; maxTokens?: number }): Promise<string>;
}

export const DEFAULT_MODEL = 'claude-sonnet-5-5';

export class ClaudeLLM implements LLM {
  private client: Anthropic;
  private model: string;

  constructor(opts: { apiKey?: string; model?: string } = {}) {
    this.client = new Anthropic({ apiKey: opts.apiKey ?? process.env.ANTHROPIC_API_KEY });
    this.model = opts.model ?? process.env.CLAUDE_MODEL ?? DEFAULT_MODEL;
  }

  async complete(req: { system: string; prompt: string; maxTokens?: number }): Promise<string> {
    const msg = await this.client.messages.create({
      model: this.model,
      max_tokens: req.maxTokens ?? 1200,
      system: req.system,
      messages: [{ role: 'user', content: req.prompt }],
    });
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
