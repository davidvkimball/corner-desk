// The demo story, run against a dashboard through its own API: the same three campaign cycles and
// owner actions as `pnpm demo`. Used by `pnpm start:demo` (opens on the finished story) and shot.ts.
export async function seedStory(base: string): Promise<void> {
  const post = async (path: string, data: unknown) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    if (!res.ok) throw new Error(`${path} failed (${res.status})`);
    return res.json();
  };
  const cycle1 = await post('/api/week', { goal: 'fill the Saturday rush' });
  // The owner rewrites the first post's sign-off, so later cycles show the owner's lesson at work.
  const first = cycle1.weeks[cycle1.weeks.length - 1].posts[0];
  await post('/api/edit', { index: 0, text: first.draft.replace('Come say hi at the counter.', 'See you at the counter, 6 AM to 2 PM.') });
  await post('/api/result', { topic: 'giveaway', outcome: 'flopped: 3 comments, no new customers' });
  await post('/api/customer', { text: 'Came by at 11 on Saturday and the cardamom buns were sold out again.' });
  await post('/api/week', { goal: 'fill the Saturday rush' });
  await post('/api/week', { goal: 'sell out the sourdough' });
}
