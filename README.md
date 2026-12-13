# Corner Desk

Campaigns that know the customer: a marketing team of AI agents for one small business, a planner, a writer and a reviewer, that learn from each other, from the owner and from customers through shared memory in [Meko](https://github.com/yugabyte/meko). Each campaign cycle is planned from what the last one taught.

The agents never pass what they learn to each other directly. Everything one of them learns goes into the business's Meko datapack, and every agent searches Meko before it acts:

- The **owner** teaches the business once: hours, what it does not offer, brand voice, best sellers, and the menu with prices (in Meko's knowledge base).
- The **planner** reads what worked and what flopped before planning the week's posts.
- The **writer** reads the facts and every lesson the reviewer has saved before drafting.
- The **reviewer** checks each draft against the facts and against the owner's **house rules**, a short style guide that only the reviewer is given (see below). When it catches a mistake a writer could repeat ("no emoji; name the baker on duty"), it saves a one-line lesson to Meko.
- The **owner** reports results ("the giveaway flopped"), which the planner reads next week.

So a lesson is taught once and reaches every future draft, and the team's rejection count should fall cycle over cycle. That number is the point of the demo, and in a real run it did not fall cleanly. Claude (`claude-sonnet-5-5`) and Meko local on 2026-12-07, a fresh datapack, three campaign cycles; after cycle 1 the owner reported that the sourdough preorder post flopped ("2 preorders, most people walked in instead") and pasted a customer's comment about the buns selling out:

| Cycle | Goal | Rejections | Lessons saved | Approved posts | Tokens per approved post | Model calls | Meko searches |
|---|---|---|---|---|---|---|---|
| 1 | fill the Saturday rush | 3 | 3 | 3 of 3 | 5,379 | 13 | 64 |
| 2 | fill the Saturday rush | 3 | 1 | 2 of 3 | 8,547 | 11 | 53 |
| 3 | sell out the sourdough | 0 | 0 (all four promoted to collective memory) | 3 of 3 | 3,882 | 7 | 31 |

Token counts are the API's own usage reports. Cycle 2 went wrong on one post, and the reason is a retrieval miss, not a writer ignoring its lessons: the Google Business writer's Meko search for rules returned the emoji and length lessons but not the baker lesson, so its draft named no baker, and three drafts in a row were sent back for it. The post was never approved, and the reviewer saved a second, reworded baker lesson that the duplicate check did not catch. The other two cycle 2 posts, which did read the baker lesson, passed first time. Cycle 3, a new goal, had every post right first time, and its clean cycle promoted all four lessons to collective memory. The first cycle 3 attempt failed before any post was written (the planner returned malformed JSON twice), so cycle 3 was run once more on the same datapack.

The owner's result reached the plan. Cycle 2's Facebook post was planned "walk-in focused, since people tend to walk in rather than preorder ... Skip the sourdough preorder pitch, which flopped last time", and cycle 3's sourdough goal was planned with "Walk-in focus, not preorders." The customer's comment reached it too: cycle 2's Instagram angle tells "the neighbor who came at 11 and found them sold out" to come shortly after 6 AM.

An earlier real run the same day (same house rules, no owner result recorded, because the result step then needed an exact topic) gave rejections 2, 0, 0 and 5,365, 3,377 and 3,422 tokens per approved post. Both runs' results are kept; neither is picked over the other.

## House rules: what only the reviewer knows

The owner's facts (hours, pickup only, the menu) go into Meko, so the writer reads them before every draft. In an earlier real run that was the whole rulebook, and Claude never broke it: 0 rejections in every cycle, nothing for the reviewer to teach, and tokens per approved post that rose a little each cycle (2,151, 2,571, 2,659) as the datapack grew.

A real bakery has more rules than facts. The owner's style guide (`houseRules` in the business file) goes to the reviewer only. It never goes into Meko, and never into the writer's or the planner's prompt (a test checks both). Alder Street Bakery's:

- Never use these words: artisanal, indulge, treat yourself, decadent, mouthwatering, irresistible.
- No emoji anywhere in a post.
- Every post names at least one baker by first name: Mira bakes Saturday and Sunday, Theo bakes Tuesday to Friday.
- Length caps: Instagram and Facebook 70 words, Google Business 50 words, Email 120 words.
- At most two hashtags, and only on Instagram.

The reviewer judges each draft against them (it is given the draft's measured word count, so a length cap is judged on the real number) and rejects a draft only when it breaks one. Because writers never see the rules, a lesson about one has to state the rule in full. In the real run cycle 1 sent back three drafts and saved three lessons (name the baker and keep hashtags to Instagram; no emoji; the length caps, each stated in full), which later drafts read from Meko. No draft ever used a banned word, so that rule was never taught. (The reviewer's own decision trace in Meko records its prompt, house rules included; the writer never searches conversations, and the planner keeps only its own past plans from conversation search.)

## Two campaign cycles that learn the customer

In the offline demo (`pnpm demo`, a scripted model), the first campaign for "fill the Saturday rush" teaches the team three things about its customers and its owner, and the next campaign for the same goal answers each one:

| Cycle 1 learned (saved to Meko) | Cycle 2 did |
|---|---|
| The owner: the giveaway flopped (3 comments, no new customers) | The planner dropped the giveaway for sourdough preorders |
| A customer: "came by at 11 and the cardamom buns were sold out again" | A new post: the buns sell out by 10 AM on Saturdays, so come early |
| The owner rewrote a sign-off before posting | Every post signs off the owner's way |
| The reviewer caught delivery (a fact) and two house rules only it holds: hype words and an emoji | Zero rejections; the lessons were promoted to collective memory |

![Dashboard after three weeks](docs/dashboard.png)

Offline, the dashboard also shows the week's decision trace as the in-memory Meko recorded it (one conversation per agent: what each read first, and every rejection or pass with its reason); with a real Meko it links to the same traces in Meko's web UI instead.

Under each post, "Writer read first" lists what the writer pulled from Meko before its first draft and which agent taught each memory: in the screenshot (cycle 3) that is the owner's facts and sign-off, the menu, and the reviewer's lessons from collective memory.

## Try it offline (no keys, no server)

Needs Node 22.18 or newer (the scripts run `.ts` files directly) and pnpm.

```sh
pnpm install
pnpm start:demo  # dashboard at http://127.0.0.1:4600 on an in-memory Meko with a scripted model,
                 # opened on the three-cycle story (pnpm start:empty starts from nothing)
pnpm demo      # the same three campaign cycles for Alder Street Bakery, in the terminal
pnpm test
pnpm typecheck
```

## Run it for real (Meko local + Claude)

1. Install and start Meko local (Linux or Apple Silicon Mac): see https://docs.mekodata.ai/quick-start, then run `meko start`. If it reports a port other than 7777, `export MEKO_URL=http://127.0.0.1:<port>`. Use `127.0.0.1`, not `localhost` (Meko listens on IPv4 loopback only), and run the first test with Meko Cloud unlinked (with a Cloud link active, `/mcp` calls go to Cloud's tool set, which Corner Desk has not been checked against).
2. `export MEKO_TOKEN=$(meko token) ANTHROPIC_API_KEY=...`
3. `pnpm check`: runs every Meko call Corner Desk makes once, on a scratch datapack ("Corner Desk check"), plus one Claude call, and prints ok, WARN or FAIL for each. Fix any FAIL before the real run.
4. `node scripts/week.ts plan "fill the Saturday rush"`
5. `node scripts/week.ts result "sourdough" "flopped: 2 preorders, most people walked in instead"` (a word from one of the topics `plan` printed is enough; with none or several matching, it lists the topics)
6. Run `plan` again and watch the plan change and the rejections fall. Or use the dashboard: `pnpm start` (with both variables set) and open http://127.0.0.1:4600. Open `meko ui` to see the memories, which agent wrote each, and the search calls in Meko's call log. With a real Meko, the dashboard links straight into Meko's web UI (same address as the API, turn it on with `meko ui start`): each agent's decision trace for the week, the posts file, the menu, and every memory by agent.

Another business: `BUSINESS=examples/bike-shop.json pnpm start` (or with `week.ts`) runs the same team for a bike repair shop, in its own datapack. Write your own file with the same shape: name, what, facts, a Markdown price list, and the house rules only the reviewer is given.

No Anthropic key? With only `MEKO_TOKEN` set, `pnpm start` and `week.ts` run the real Meko with the scripted model (in a separate datapack, "Alder Street Bakery (scripted)"), so you can watch the memories, lessons, promotion, decision traces and artifacts land in `meko ui` without any model calls.

Settings: `MEKO_URL` (default `http://127.0.0.1:7777`), `MEKO_DATAPACK` (default the business name), `CLAUDE_MODEL` (default `claude-sonnet-5-5`), `BUSINESS` (a JSON file shaped like `SAMPLE_BUSINESS` in `src/offline.ts`).

## The menu, in Meko's knowledge base

The owner's menu (`menu` in the business file, Markdown with prices) goes into the datapack's knowledge base as `menu.md`. The writer and the reviewer search it next to the shared memories: the writer quotes a price only as the menu gives it, and the reviewer checks every price against it. Meko local reads knowledge files from disk (`knowledgebase_upload_file`), so Corner Desk writes the menu to `.corner-desk/knowledge/<datapack>/menu.md` first; this needs `MEKO_TOKEN` and a Meko on the same computer. Meko keys knowledge files by their content, so when the menu changes Corner Desk deletes the older `menu.md` once the new one is indexed (the old prices would otherwise stay searchable; until then both are kept, so the team is never without a menu). If the upload fails, the team carries on with the facts alone.

## The owner's edits teach the team

The owner can rewrite any draft on the dashboard before posting it ("edit before you post it"). The model states what changed as one general lesson for writers (for example, the sign-off the owner prefers) and Corner Desk saves it to Meko as the owner's own memory, next to the owner's facts. The writer reads it with the reviewer's lessons, so every later draft is written the owner's way, and the reviewer checks it too. A one-off change teaches nothing, and the same lesson is never saved twice. In the offline demo the owner swaps "Come say hi at the counter." for "See you at the counter, 6 AM to 2 PM." after week 1, and every post in weeks 2 and 3 signs off that way.

## Proven lessons become collective memory

A reviewer lesson starts as one agent's memory. When a week goes by with every post right first time, the lessons the writer read that week have proved themselves, and the reviewer promotes them to the datapack's collective memory with Meko's `memory_promote` (the shared knowledge every agent of the datapack relies on). Promotion moves a memory out of memory search and into the knowledge base, so the writer and the reviewer also search the knowledge base for rules; promoted lessons come back tagged with the agent that taught them (`metadata_filters.source` is `memory`) and show as "collective" on the dashboard. The promotion is a turn in the reviewer's decision trace, and the week's artifact lists what was promoted. It can't be undone in Meko, so Corner Desk only promotes after a clean week, and only lessons the writer actually read. If Meko stops partway through a promotion, the lessons it did promote are still reported. One Meko-side caveat: a memory with no stored vector gets its knowledge-base entry only on Meko's next background embedding pass, so for a moment it can be missing from both searches.

## Tokens: learning costs less

Every model call in a week is counted (`metered` in `src/llm.ts`): real input and output tokens from the API's usage report, or an estimate of 4 characters a token for the offline model. The dashboard shows tokens per approved post for each week, and `week.ts` prints them. Fewer redrafts mean fewer calls, so shared memory should pay for itself. In the real run (table at the top) cycle 1 took 13 calls and 5,379 tokens per approved post, cycle 2 took 11 calls and 8,547 (one post never approved, so fewer posts share the cost), and cycle 3 took 7 calls and 3,882. In the offline demo (a scripted model, so these numbers show the mechanism, not a real result) cycle 1 takes 13 calls (about 2,070 estimated tokens per approved post), cycle 2 takes 7 (about 1,330) and cycle 3 about 1,250. Each agent also asks Meko for a handful of relevant items (5 to 8 per search) instead of being handed every memory, so prompts stay small as the datapack grows. Meko's search reply carries its own `token_savings` estimate (200 tokens a memory, 1000 a knowledge chunk, measured against sending the whole knowledge base); Corner Desk adds it up per week (`context` in the week report) and `week.ts` prints it next to the number of Meko searches, which also falls week over week (64, 53, 31 in the real run; 63 to 30 in the demo).

## Decision traces in Meko

Each week every agent gets its own Meko conversation ("Alder Street Bakery, week 2: fill the Saturday rush (writer)"), and each decision is a turn in it: the prompt, the reply, and a line of reasoning such as "Read 7 memories from Meko first: 4 from the owner, 3 from the reviewer" or "Rejected: ... Saved a lesson for every writer: ...". The agent's searches and saved lessons carry the same conversation id, so in `meko ui` each turn shows the searches behind it (Meko's decision trace) and the lessons it produced. Conversations are created through Meko's MCP endpoint (`/mcp`, `conversation_create` and `conversation_add_message`), since REST has no route for them. At the end of each week the approved posts and new lessons are kept as a Markdown artifact (`week-N-posts.md`, `artifact_put`) on the planner's conversation. If recording a trace fails, the week still runs and the failure is reported. The conversations are context too: before planning, the planner searches past conversations (`force_source: "conversation"`, its own current one left out) for its earlier plans, so it can vary topics and repeat what worked; its decision trace counts them ("2 past decisions from earlier conversations"). Meko indexes turns in the background, so a plan made right after the last one may not see it yet; that search is best effort.

## How it is built

![Architecture: the owner and three agents share one Meko datapack: memories, knowledge base with collective memory, conversations and artifacts](docs/architecture.svg)


- `src/meko.ts`: `HttpMeko`, a small client for Meko local's REST API (`/api/v1/datapacks`, `/datapacks/:id/memories`, `/datapacks/:id/search` with `force_source: "memory"`, Bearer token) plus six MCP tool calls (`conversation_create`, `conversation_add_message`, `knowledgebase_upload_file`, `knowledgebase_delete_document`, `artifact_put`, `memory_promote`) and `GET .../knowledge-bases/documents` to find an older menu; search uses `force_source` `memory`, `knowledge_base` or `conversation`. `MemoryMeko` is an in-memory stand-in with the same interface.
- `src/check.ts` and `scripts/check.ts`: `pnpm check`, the setup smoke test (every Meko call once on a scratch datapack, plus one Claude call).
- `scripts/proof.ts`: `pnpm proof`, the shared memory proof: one process (the reviewer) saves a lesson to Meko, then a brand new process (a writer) finds it by searching Meko, attributed to the reviewer. Nothing else connects the two. Uses its own datapack.
- `src/team.ts`: the three agents and the weekly loop. Each agent's memories are attributed with Meko's `agent_id`, so Meko knows who taught what.
- `src/llm.ts`: one Claude call per step through `@anthropic-ai/sdk`, and a meter that counts each week's tokens.
- `src/server.ts` and `public/index.html`: the dashboard (node:http, one page, no framework).
- `src/offline.ts`: a scripted model for the demo and tests, and the sample bakery with its house rules. It writes like a careless new hire and only stops when a lesson in memory tells it to, so any learning in the demo has to come through the store.

## License

MIT. Third-party pieces (Motion, the nnnoise grain, Lucide icons, and the two fonts) and their licenses are listed in [CREDITS.md](CREDITS.md).
