# Corner Desk

Campaigns that know the customer: a marketing team of AI agents for one small business, a planner, a writer and a reviewer, that learn from each other, from the owner and from customers through shared memory in [Meko](https://github.com/yugabyte/meko). Each campaign cycle is planned from what the last one taught.

The agents never pass what they learn to each other directly. Everything one of them learns goes into the business's Meko datapack, and every agent searches Meko before it acts:

- The **owner** teaches the business once: hours, what it does not offer, brand voice, best sellers, and the menu with prices (in Meko's knowledge base).
- The **planner** reads what worked and what flopped before planning the week's posts.
- The **writer** reads the facts and every lesson the reviewer has saved before drafting.
- The **reviewer** checks each draft against the facts. When it catches a mistake a writer could repeat ("never offer delivery, we are pickup only"), it saves a one-line lesson to Meko.
- The **owner** reports results ("the giveaway flopped"), which the planner reads next week.

So a lesson is taught once and reaches every future draft, and the team's rejection count falls cycle over cycle. That number is the point of the demo:

```
Cycle 1: Reviewer rejections: 3   (three lessons saved to Meko)
Cycle 2: Reviewer rejections: 0   (the writer read them first; a clean cycle proves them,
                                   so they are promoted to Meko's collective memory)
Cycle 3: Reviewer rejections: 0   (the writer now reads them from collective memory)
```

## Two campaign cycles that learn the customer

In the offline demo (`pnpm demo`, a scripted model), the first campaign for "fill the Saturday rush" teaches the team three things about its customers and its owner, and the next campaign for the same goal answers each one:

| Cycle 1 learned (saved to Meko) | Cycle 2 did |
|---|---|
| The owner: the giveaway flopped (3 comments, no new customers) | The planner dropped the giveaway for sourdough preorders |
| A customer: "came by at 11 and the cardamom buns were sold out again" | A new post: the buns sell out by 10 AM on Saturdays, so come early |
| The owner rewrote a sign-off before posting | Every post signs off the owner's way |
| The reviewer caught delivery, "open every day" and a superlative | Zero rejections; the lessons were promoted to collective memory |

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
5. `node scripts/week.ts result "giveaway" "flopped: 3 comments, no new customers"`
6. Run `plan` again and watch the plan change and the rejections fall. Or use the dashboard: `pnpm start` (with both variables set) and open http://127.0.0.1:4600. Open `meko ui` to see the memories, which agent wrote each, and the search calls in Meko's call log. With a real Meko, the dashboard links straight into Meko's web UI (same address as the API, turn it on with `meko ui start`): each agent's decision trace for the week, the posts file, the menu, and every memory by agent.

Another business: `BUSINESS=examples/bike-shop.json pnpm start` (or with `week.ts`) runs the same team for a bike repair shop, in its own datapack. Write your own file with the same shape: name, what, facts and a Markdown price list.

No Anthropic key? With only `MEKO_TOKEN` set, `pnpm start` and `week.ts` run the real Meko with the scripted model (in a separate datapack, "Alder Street Bakery (scripted)"), so you can watch the memories, lessons, promotion, decision traces and artifacts land in `meko ui` without any model calls.

Settings: `MEKO_URL` (default `http://127.0.0.1:7777`), `MEKO_DATAPACK` (default the business name), `CLAUDE_MODEL` (default `claude-sonnet-5-5`), `BUSINESS` (a JSON file shaped like `SAMPLE_BUSINESS` in `src/offline.ts`).

## The menu, in Meko's knowledge base

The owner's menu (`menu` in the business file, Markdown with prices) goes into the datapack's knowledge base as `menu.md`. The writer and the reviewer search it next to the shared memories: the writer quotes a price only as the menu gives it, and the reviewer checks every price against it. Meko local reads knowledge files from disk (`knowledgebase_upload_file`), so Corner Desk writes the menu to `.corner-desk/knowledge/<datapack>/menu.md` first; this needs `MEKO_TOKEN` and a Meko on the same computer. Meko keys knowledge files by their content, so when the menu changes Corner Desk deletes the older `menu.md` once the new one is indexed (the old prices would otherwise stay searchable; until then both are kept, so the team is never without a menu). If the upload fails, the team carries on with the facts alone.

## The owner's edits teach the team

The owner can rewrite any draft on the dashboard before posting it ("edit before you post it"). The model states what changed as one general lesson for writers (for example, the sign-off the owner prefers) and Corner Desk saves it to Meko as the owner's own memory, next to the owner's facts. The writer reads it with the reviewer's lessons, so every later draft is written the owner's way, and the reviewer checks it too. A one-off change teaches nothing, and the same lesson is never saved twice. In the offline demo the owner swaps "Come say hi at the counter." for "See you at the counter, 6 AM to 2 PM." after week 1, and every post in weeks 2 and 3 signs off that way.

## Proven lessons become collective memory

A reviewer lesson starts as one agent's memory. When a week goes by with every post right first time, the lessons the writer read that week have proved themselves, and the reviewer promotes them to the datapack's collective memory with Meko's `memory_promote` (the shared knowledge every agent of the datapack relies on). Promotion moves a memory out of memory search and into the knowledge base, so the writer and the reviewer also search the knowledge base for rules; promoted lessons come back tagged with the agent that taught them (`metadata_filters.source` is `memory`) and show as "collective" on the dashboard. The promotion is a turn in the reviewer's decision trace, and the week's artifact lists what was promoted. It can't be undone in Meko, so Corner Desk only promotes after a clean week, and only lessons the writer actually read. If Meko stops partway through a promotion, the lessons it did promote are still reported. One Meko-side caveat: a memory with no stored vector gets its knowledge-base entry only on Meko's next background embedding pass, so for a moment it can be missing from both searches.

## Tokens: learning costs less

Every model call in a week is counted (`metered` in `src/llm.ts`): real input and output tokens from the API's usage report, or an estimate of 4 characters a token for the offline model. The dashboard shows tokens per approved post for each week, and `week.ts` prints them. Fewer redrafts mean fewer calls, so shared memory should pay for itself. In the offline demo (a scripted model, so these numbers show the mechanism, not a real result) cycle 1 takes 13 calls (about 1,690 tokens per approved post), cycle 2 takes 7 (about 1,130, a 33% drop) and cycle 3 about 1,060. Each agent also asks Meko for a handful of relevant items (5 to 8 per search) instead of being handed every memory, so prompts stay small as the datapack grows. Meko's search reply carries its own `token_savings` estimate (200 tokens a memory, 1000 a knowledge chunk, measured against sending the whole knowledge base); Corner Desk adds it up per week (`context` in the week report) and `week.ts` prints it next to the number of Meko searches, which also falls week over week (63 to 30 in the demo).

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
- `src/offline.ts`: a scripted model for the demo and tests. It writes like a careless new hire and only stops when a lesson in memory tells it to, so any learning in the demo has to come through the store.

## License

MIT
