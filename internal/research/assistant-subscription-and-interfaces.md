# Claude subscription and interfaces for the Assistant — 30 December 2026

Research for [issue 25](https://github.com/PatrykPodworski/gwonmac/issues/25).
All sources were read on 30 December 2026. No Claude call and no game test was
made. This is a reading of public terms, not legal advice.

## Answer

- **Private version: yes.** The owner can pay with their own plan if the
  Assistant runs Claude Code or the Agent SDK, signed in with the owner's own
  login. Anthropic states that this use draws from the plan limits.
- **Direct calls to the Claude API: no.** They need an API key. Max and Ultra
  plans include monthly API credits that can pay for them.
- **Interface: tools through MCP.** The best fit is the TypeScript Agent SDK
  with tools that run inside the gwonmac main process. It opens no port.
- **Public version: plan for API keys.** gwonmac may not offer a Claude login or
  send other users' requests through their plans.

## 1. What the subscription covers

| Way to run Claude | Paid by the plan? | Source |
| --- | --- | --- |
| Claude Code, interactive | Yes | [Plan article][cc-plan] |
| `claude -p` (headless), signed in with the plan | Yes, draws from plan limits | [Agent SDK article][sdk-plan] |
| Agent SDK, signed in with the plan | Yes, draws from plan limits | [Agent SDK article][sdk-plan] |
| `claude -p` or Agent SDK with an API key | No. API billing, or monthly API credits | [API credits][credits] |
| `claude --bare -p` | No. Bare mode ignores the plan login | [Headless][headless] |
| Claude API (Messages) | No. API billing, or monthly API credits | [API credits][credits] |
| Claude Desktop with a local MCP server | Yes. It is a Claude app | [Limits][limits], [local MCP][local-mcp] |

A separate Agent SDK credit was announced for June 2026. Anthropic paused it on
15 June 2026. The update of 7 October 2026 confirms that plan sign-in still draws
from the plan limits ([source][sdk-plan]).

### Sign-in

- The normal login is `/login` in Claude Code. On macOS it is stored in the
  Keychain ([Authentication][auth]).
- For scripts, `claude setup-token` makes a one-year token for
  `CLAUDE_CODE_OAUTH_TOKEN`. It needs a paid plan ([Authentication][auth]).
- An `ANTHROPIC_API_KEY` in the environment has priority over the plan. With
  `-p` it is always used. The Assistant must remove it from the child process
  environment, or the owner pays API prices ([Authentication][auth]).

### What the terms say about another app that drives Claude

- Plan limits "assume ordinary, individual usage of Claude Code and the Agent
  SDK" ([Legal][legal]).
- Plan login is for the subscriber only. It is "designed to support ordinary use
  of Claude Code and other native Anthropic applications" ([Legal][legal]).
- Developers who build products for others "should use API key authentication".
  They may not offer Claude.ai login, route requests through users' plans, or
  collect Claude.ai credentials ([Legal][legal]).
- The consumer terms forbid automated access, except with an API key "or where we
  otherwise explicitly permit it" ([Consumer terms][consumer], EEA version,
  effective 8 October 2025).
- For third-party tools, an API key is "the preferred way". Anthropic may allow
  some tools on a plan, and may charge them to usage credits instead. Tools that
  hide their identity or "route third-party traffic against subscription limits"
  are prohibited ([Login article][login]).

**Reading (inference).** The private Assistant is one subscriber who uses the
Agent SDK for themselves. The [Agent SDK article][sdk-plan] and the
[legal page][legal] name that use. We treat them as the explicit permission that
the consumer terms ask for. No page describes this exact case: a personal desktop
app that starts the SDK. The permission can change, because Anthropic already
announced and paused one change.

Do not copy the plan token into direct API calls. Let Claude Code or the SDK own
the login.

## 2. Limits and cost

### Plan limits

| Plan | Price per month | Limits | Monthly API credits |
| --- | --- | --- | --- |
| Pro | $20 (US) | Five-hour and weekly | None |
| Max | $100 | 5 × Pro, five-hour and weekly, plus a weekly Fable limit | $100 |
| Ultra | $200 | 10 × Pro per week, plus a weekly Fable limit. No five-hour limit for verified accounts | $200 |

Sources: [Pro][pro], [Max][max], [Ultra][ultra], [API credits][credits].

- The cited plan and limits pages give no token or message count. They give only
  multiples of Pro.
- All Claude products share one limit ([Limits][limits]). The Assistant therefore
  competes with the owner's coding work.
- At the limit, requests stop. If usage credits are on, requests continue at
  standard API prices ([Usage credits][usage-credits]).
- The SDK reports limits with a `rate_limit_event`. It can carry the status, the
  use level and the reset time ([TypeScript reference][ts]). The chat can show it.
- Advice counts as use. An Assistant that calls Claude on a timer uses the limit
  while the player asks nothing.

### API prices and an example

Prices are from the [pricing page][pricing]. The example is our assumption, not a
measurement: one question makes 3 model calls, with 60,000 input tokens and 1,500
output tokens in total, and no prompt cache.

| Model | Input / output per million tokens | One question | Questions for $100 |
| --- | --- | --- | --- |
| Haiku 5.5 (prompt up to 100,000 tokens) | $0.10 / $0.50 | $0.007 | about 14,800 |
| Sonnet 5.6 | $2 / $10 | $0.135 | about 740 |
| Opus 5.6 | $4 / $20 | $0.27 | about 370 |
| Fable 5.2 | $8 / $40 | $0.54 | about 185 |

Cache reads cost 0.025 to 0.1 of the input price, so repeated context can cost
much less.

### Comparison

| | Plan login | API key |
| --- | --- | --- |
| Extra cost | None within the limits | Per token. Max and Ultra credits are used first |
| Limit | Five-hour and weekly, shared with other Claude use | Credit balance, spend cap and [rate limits][rate] |
| Cost control | Limits, plus an optional usage-credit cap | Workspace spend limit |
| Training on data | The user's setting decides | Not by default under commercial terms |
| Interface | Claude Code or Agent SDK only | Agent SDK, `claude -p` or Messages API |

Data policy source: [Data usage][data]. On a consumer plan, retention is 30 days
when training is off, and 5 years when it is on.

On Max or Ultra, the owner can use both paths. The same SDK code runs with the
plan login or with an API key. The credits need a linked Console organization and
expire each billing cycle ([API credits][credits]).

## 3. How the agent can read gwonmac

The SDK is a library that runs the Claude Code binary. It bundles that binary and
needs Node.js 18.14 or later ([SDK overview][sdk], [Quickstart][quick]). The
gwonmac main process runs on Node.js and already owns native resources, files and
network policy ([AGENTS.md](../../AGENTS.md)).

| Interface | How it works | For | Against |
| --- | --- | --- | --- |
| **In-process MCP tools** | `createSdkMcpServer()` runs tool handlers in the host app ([Custom tools][tools]) | No port. Typed, read-only, live data | Works only when gwonmac hosts the SDK |
| **stdio MCP server** | Claude starts a local program ([MCP][mcp]) | Works with Claude Code and Claude Desktop | The program is a new process. It needs its own link to the running app |
| **HTTP MCP server on localhost** | Claude connects to a URL ([MCP][mcp]) | The running app can serve it | Opens a port. It must check `Origin`, and should bind to 127.0.0.1 and use authentication ([MCP specification][mcp-http]) |
| **Plain HTTP or socket** | Claude needs a shell or fetch tool, or an MCP wrapper | None over MCP | Gives the agent wider tools than it needs |
| **Files** | Claude reads files with its Read tool | Simple. Suits the wiki index and saved state | No live data unless gwonmac writes it often. Files can hold data that must stay on the Mac |

Facts about the current repository:

- gwonmac has no local server for other programs. I searched `src/main` for
  `createServer`, `listen(` and `127.0.0.1`. The only match is a socket fixture
  for tests.
- `inventory.json` holds the last seen items of each character and the shared
  storage. `build-library.json` holds builds. Paths are in
  `src/main/core/paths.ts`. That list has no file for mission or title progress.
- `AGENTS.md` forbids an arbitrary filesystem or network bridge. Each tool must be
  named, typed, bounded and read-only.

The Messages API has an MCP connector, but it accepts only servers that are public
over HTTP ([MCP connector][connector]). With the Messages API, gwonmac must run
the tool loop itself.

### Recommended shape for the private version

1. Run the TypeScript Agent SDK from the main process, with streaming input. The
   documentation recommends streaming input for a chat ([Streaming][stream]).
2. Give it in-process tools only, for example `get_character` and `search_wiki`.
3. Set `tools: []`, `settingSources: []` and `strictMcpConfig: true`. This removes
   the built-in tools, the owner's personal settings and other MCP servers
   ([TypeScript reference][ts]).
4. Filter account identifiers and other players' names inside each tool.
5. Keep the tool definitions separate from the SDK. A stdio or HTTP server can
   then reuse them.

If the Assistant lives outside gwonmac, use an MCP server over stdio or localhost
HTTP. If it uses `claude -p`, do not depend on the default mode: Anthropic says
`--bare` will become the default for `-p`, and bare mode ignores the plan login
([Headless][headless]).

## 4. What a public version needs

| Option | Who pays | Status |
| --- | --- | --- |
| **Each user's own API key** | The user | Clearly allowed. Max and Ultra users can use their monthly credits |
| **Linked billing** | The user's Console organization | Beta. Needs a back end with an identity provider, and a review by Anthropic. Does not accept Claude plans ([article][linked], [setup][linked-setup]) |
| **The user's own Claude Code, unmodified** | The user's plan or key | Possible under the [legal page][legal], with conditions. Ask Anthropic first |
| **gwonmac as an MCP server for the user's Claude app** | The user's plan | gwonmac touches no login. The chat is then not in the game |
| **Sign in with Claude** | Nobody. It only confirms identity | Cannot use the plan ([article][signin]) |

**Recommendation:** each user's own API key. It needs no server. It does need a
place for the key: `AGENTS.md` forbids credentials in files and a fallback secret
store, so a Keychain item needs a decision.

The third option is not clear. The legal page lets a product run the unmodified
Claude Code binary when each user signs in with their own plan. The product owner
must accept the Commercial Terms and keep every login method. The
[SDK overview][sdk] says that products may not offer claude.ai login or rate
limits without approval, "including agents built on the Claude Agent SDK".

Blockers to record:

- The Agent SDK is not open source. Its [licence file][sdk-licence] reserves all
  rights and points to the Commercial Terms. gwonmac is GPL-3.0-only. Shipping
  both together needs a licence check.
- The product may not use the names "Claude Code" or "Claude Code Agent".
  "Powered by Claude" is allowed ([SDK overview][sdk]).

## 5. Not confirmed

- **This exact case.** No page names a personal desktop app that starts the SDK on
  the owner's plan. Looked in: legal page, SDK overview, login article, Agent SDK
  article, consumer terms.
- **Plan or usage credits.** The Agent SDK article says third-party app use draws
  from the plan limits. The login article says Anthropic may charge it to usage
  credits. No page says which apps are affected.
- **Plan size in tokens or questions.** Looked in: the Pro, Max, Ultra and limits
  articles. A measurement on the owner's plan is needed.
- **The owner's plan.** The ticket does not name it. It decides whether monthly
  API credits exist.
- **Real tokens and delay per question.** The table in section 2 is an
  assumption. A prototype must measure it.
- **The SDK inside packaged gwonmac.** Not tested: the bundled binary with ASAR,
  code signing and the app's hardening.
- **Network policy.** The SDK's child process makes its own connections, so I
  expect gwonmac's allowlists not to cover it. Not tested.
- **Consumer terms outside the EEA.** The site served the EEA and Switzerland
  version. Other versions were not read.
- **GPL and the SDK together.** No legal source was checked.

[auth]: https://code.claude.com/docs/en/authentication
[cc-plan]: https://support.claude.com/en/articles/11145838
[connector]: https://platform.claude.com/docs/en/agents-and-tools/mcp-connector
[consumer]: https://www.anthropic.com/legal/consumer-terms
[credits]: https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans
[data]: https://code.claude.com/docs/en/data-usage
[headless]: https://code.claude.com/docs/en/headless
[legal]: https://code.claude.com/docs/en/legal-and-compliance
[limits]: https://support.claude.com/en/articles/11647753
[linked]: https://support.claude.com/en/articles/18467110
[linked-setup]: https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing/set-up-your-app
[local-mcp]: https://support.claude.com/en/articles/10949351
[login]: https://support.claude.com/en/articles/13189465-log-in-to-your-claude-account
[max]: https://support.claude.com/en/articles/11049741-what-is-the-max-plan
[mcp]: https://code.claude.com/docs/en/mcp
[mcp-http]: https://modelcontextprotocol.io/specification/latest/basic/transports/streamable-http
[pricing]: https://platform.claude.com/docs/en/about-claude/pricing
[pro]: https://support.claude.com/en/articles/8325606-what-is-the-pro-plan
[quick]: https://code.claude.com/docs/en/agent-sdk/quickstart
[rate]: https://platform.claude.com/docs/en/api/rate-limits
[sdk]: https://code.claude.com/docs/en/agent-sdk/overview
[sdk-licence]: https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/LICENSE.md
[sdk-plan]: https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
[signin]: https://support.claude.com/en/articles/19079089-use-your-claude-account-to-sign-in-to-other-apps
[stream]: https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode
[tools]: https://code.claude.com/docs/en/agent-sdk/custom-tools
[ts]: https://code.claude.com/docs/en/agent-sdk/typescript
[ultra]: https://support.claude.com/en/articles/17728952
[usage-credits]: https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans
