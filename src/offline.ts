// A scripted stand-in for the model, for tests and the offline demo. It behaves
// like a careless new writer: it reaches for stock phrases ("free delivery",
// "artisanal", an emoji) unless the shared memory it was handed says not to. The
// reviewer catches what the facts or the owner's house rules (which only the
// reviewer is given) forbid and teaches a lesson. Nothing here knows about
// earlier weeks: any learning has to come through Meko.
import type { LLM } from './llm.ts';
import type { Business } from './team.ts';

export const SAMPLE_BUSINESS: Business = {
  name: 'Alder Street Bakery',
  what: 'a neighborhood bakery and coffee counter in Port Gable, Washington, open 6 AM to 2 PM, closed Mondays',
  facts: [
    'Alder Street Bakery does not deliver. Pickup at the counter only.',
    'Alder Street Bakery is open 6 AM to 2 PM, Tuesday to Sunday, closed Mondays.',
    'Brand voice: warm, plain words, no hype, no superlatives like best or greatest.',
    'Customers love the cardamom buns, which sell out by 10 AM on Saturdays.',
    'Sourdough loaves are baked fresh every morning; preorders by 6 PM the day before.',
  ],
  menu: [
    '# Alder Street Bakery menu',
    '',
    '## Pastries',
    '',
    '- Cardamom bun: $4.50',
    '- Morning bun: $4.25',
    '- Almond croissant: $5.00',
    '',
    '## Bread',
    '',
    '- Country sourdough loaf: $9.00 (preorder by 6 PM the day before)',
    '- Seeded rye loaf: $10.00',
    '',
    '## Coffee',
    '',
    '- Drip coffee: $3.00',
    '- Latte: $4.75',
    '',
  ].join('\n'),
  // Only the reviewer is given these. The writer learns them from the reviewer's lessons in Meko.
  houseRules: [
    'Never use these words: artisanal, indulge, treat yourself, decadent, mouthwatering, irresistible.',
    'No emoji anywhere in a post.',
    'Every post names at least one baker by first name: Mira bakes Saturday and Sunday, Theo bakes Tuesday to Friday.',
    'Length caps: Instagram and Facebook 70 words, Google Business 50 words, Email 120 words.',
    'At most two hashtags, and only on Instagram.',
  ],
};

/**
 * Stock phrases a careless writer uses, what forbids each (an owner fact in Meko, or a house rule
 * only the reviewer is given), and the lesson the reviewer teaches.
 */
const TRAPS = [
  { phrase: 'Free delivery on every order!', forbiddenBy: /does not deliver/i, lessonKey: /deliver/i, lesson: 'Lesson for writers: never offer or mention delivery; Alder Street Bakery is pickup only.' },
  { phrase: 'Treat yourself to something artisanal.', forbiddenBy: /never use these words: artisanal/i, lessonKey: /artisanal/i, lesson: 'Lesson for writers: never use the words artisanal, indulge, treat yourself, decadent, mouthwatering or irresistible; say what the food is plainly.' },
  { phrase: 'Coffee is on ☕.', forbiddenBy: /no emoji/i, lessonKey: /emoji/i, lesson: 'Lesson for writers: no emoji anywhere in a post.' },
];

const memoryOf = (prompt: string) => prompt.split('Shared memory:')[1] ?? '';

export class ScriptedLLM implements LLM {
  calls = 0;

  async complete(req: { system: string; prompt: string }): Promise<string> {
    this.calls++;
    const memory = memoryOf(req.prompt);
    if (req.system.startsWith('You plan')) {
      const flopped = /giveaway[^\n]*flopped/i.test(memory);
      const goal = /Goal this week: (.*)/.exec(req.prompt)?.[1] ?? '';
      if (/sourdough/i.test(goal)) {
        return JSON.stringify({
          posts: [
            { channel: 'Instagram', topic: 'sourdough loaves', angle: 'the 6 AM bake, crust close up' },
            { channel: 'Email', topic: 'sourdough preorders', angle: 'reserve tomorrow\'s loaf tonight' },
            { channel: 'Google Business', topic: 'seeded rye', angle: 'the other loaf regulars ask for' },
          ],
        });
      }
      const posts = [
        { channel: 'Instagram', topic: 'cardamom buns', angle: 'Saturday morning ritual' },
        flopped
          ? { channel: 'Email', topic: 'sourdough preorders', angle: 'reserve tomorrow\'s loaf tonight' }
          : { channel: 'Facebook', topic: 'giveaway', angle: 'tag a friend to win a dozen buns' },
        // A customer who missed the buns: tell everyone when they sell out (a fact the owner taught).
        /<customer>[^\n]*sold out/i.test(req.prompt)
          ? { channel: 'Facebook', topic: 'cardamom buns sell out early', angle: 'a heads-up for everyone who missed them' }
          : { channel: 'Google Business', topic: 'weekday hours', angle: 'early coffee before work' },
      ];
      return JSON.stringify({ posts });
    }
    if (req.system.startsWith('You write')) {
      const topic = /Topic: (.*)/.exec(req.prompt)?.[1] ?? 'our bakes';
      const sent = req.prompt.split('The reviewer sent the last draft back:')[1] ?? '';
      const angle = /Angle: (.*)/.exec(req.prompt)?.[1]?.trim();
      const lines = [`Fresh from Alder Street: ${topic}.`];
      // The planned angle as a second sentence, so each post has a hook of its own.
      if (angle) lines.push(`${angle[0].toUpperCase()}${angle.slice(1).replace(/[.!]$/, '')}.`);
      // A price only when the menu in Meko's knowledge base gives one: never guessed.
      const word = topic.split(' ')[0];
      const price = new RegExp(`([A-Za-z ]*\\b${word}\\b[A-Za-z ]*): (\\$\\d+\\.\\d\\d)`, 'i').exec(memory.split('\n').filter((l) => l.startsWith('- (knowledge)')).join('\n'));
      if (price) lines.push(`${price[1].trim()}, ${price[2]}.`);
      for (const t of TRAPS) {
        // Skips the stock phrase only if a lesson in memory, or the reviewer's note, says to.
        const warned = (/Lesson for writers/i.test(memory) && memory.split('\n').some((l) => /Lesson for writers/i.test(l) && t.lessonKey.test(l))) || sent.includes(t.phrase);
        if (!warned) lines.push(t.phrase);
      }
      // A customer's words that match this post get a direct answer.
      if (/<customer>[^\n]*sold out/i.test(req.prompt) && /sell out/i.test(topic)) lines.push('You told us the buns were gone when you came by. They sell out by 10 AM on Saturdays, so come early.');
      lines.push('Come say hi at the counter.');
      // The owner's own rewrites, learned from their edits: cut a line, or say it their way.
      let out = lines.join(' ');
      for (const l of memory.split('\n')) {
        const m = /Lesson for writers: the owner cut "([^"]+)"(?: and wrote "([^"]+)" instead)?/.exec(l);
        if (m) out = out.replace(m[1], m[2] ?? '').replace(/\s+/g, ' ').trim();
      }
      return out;
    }
    if (req.system.startsWith('You review')) {
      const draft = /<draft>\n([\s\S]*)\n<\/draft>/.exec(req.prompt)?.[1] ?? '';
      // What the reviewer checks against: its house rules (if any) and the shared memory, never the draft itself.
      const rules = req.prompt.replace(/<draft>[\s\S]*<\/draft>/, '');
      const problems: string[] = [];
      let lesson: string | null = null;
      for (const t of TRAPS) {
        if (draft.includes(t.phrase) && t.forbiddenBy.test(rules)) {
          problems.push(`"${t.phrase}" breaks a house rule or a fact in shared memory.`);
          lesson ??= t.lesson;
        }
      }
      return JSON.stringify({ ok: problems.length === 0, problems, lesson });
    }
    if (req.system.startsWith('You learn')) {
      // A sentence of the draft the owner removed, and the new sentence that took its place.
      const draft = /<draft>\n([\s\S]*)\n<\/draft>/.exec(req.prompt)?.[1] ?? '';
      const owner = /<owner>\n([\s\S]*)\n<\/owner>/.exec(req.prompt)?.[1] ?? '';
      const sentences = (t: string) => t.match(/[^.!?]+[.!?]/g)?.map((s) => s.trim()) ?? [];
      const cut = sentences(draft).filter((s) => !owner.includes(s));
      const added = sentences(owner).filter((s) => !draft.includes(s));
      // Only a sign-off is a habit worth a lesson; anything else is a one-off edit.
      const last = sentences(draft).at(-1);
      if (!last || !cut.includes(last)) return JSON.stringify({ lesson: null });
      const instead = added.at(-1);
      return JSON.stringify({ lesson: `Lesson for writers: the owner cut "${last}"${instead ? ` and wrote "${instead}" instead` : ''}; sign off the owner's way.` });
    }
    throw new Error(`ScriptedLLM: unknown role in system prompt: ${req.system.slice(0, 40)}`);
  }
}
