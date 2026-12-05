# Set up AI

BladeVault works fully without AI. Connect an AI model when you want [Chat](chat.md) to answer questions about your vault, or want help with price monitoring: reading prices the page parsers miss, fixing broken store pages, finding knives at other stores, and supervising checks. One connection serves all of them.

AI needs the BladeVault server: it works in the desktop app, Docker, Helm, and a source checkout, but not in the static web app.

## What you need

Any **OpenAI-compatible** endpoint:

| Kind                                   | Base URL example            | API key           |
| -------------------------------------- | --------------------------- | ----------------- |
| Ollama on this computer                | `http://localhost:11434/v1` | Not needed        |
| LM Studio                              | `http://localhost:1234/v1`  | Not needed        |
| OpenAI                                 | `https://api.openai.com/v1` | Your API key      |
| A gateway (OpenCode Go, OpenRouter, …) | The gateway's `/v1` URL     | The gateway's key |

A local model keeps everything on your computer. With a hosted model, the knife details a feature needs are sent to that provider; notes, photos, and keys never are.

## Connect a model

1. Open **Settings → AI / MCP**.
2. Under **AI connection for price drops and chat**, enter the **Base URL**.
3. Enter an **API key** if the endpoint needs one. It is stored next to the vault, outside backups, and only its last four characters are shown.
4. If the gateway needs extra headers, enter them as a JSON object in **Custom headers**, for example `{"x-opencode-session": "bladevault"}`. Keep keys in the API key field: custom headers are included in backups.
5. Select **Discover models** and pick a model, or type a model ID.
6. Select **Test connection**. It reads a sample price and says whether the model reasons before it answers.

Docker and Helm can provide the key with `BLADEVAULT_PRICE_AI_API_KEY` instead.

## Use it for Chat

Chat only needs the connection. In the **Chat** block of **Settings → AI / MCP**:

- **Chat model** — the model for new chats (the connection's model by default). Each chat can switch model and reasoning level later.
- **Tool mode** — **Auto** (default) works for most models. Choose another mode only when **Test tool calling** fails.
- **Chat requests per day** (100) and **Chat tokens per day** (1,000,000) cap Chat in **Limited** usage mode. Chat and price monitoring have separate budgets.

See [Ask about your vault in Chat](chat.md).

## Use it for price monitoring

1. Open **Settings → Price monitoring → AI assistance**.
2. Turn on **Use AI**. Nothing is sent to an AI service for price monitoring while it is off.
3. Choose **AI usage**:
   - **Limited** (default) — for paid APIs and slow local models. **Requests per day** (200), **Tokens per day** (2,000,000), and **AI per product at most every** (24 hours). When a cap is reached, AI stops until midnight and monitoring continues without it.
   - **Unlimited (always run)** — for cheap or local models. No daily caps; stores, not tokens, set the pace.
4. Keep or turn off the helpers. Defaults:

| Helper                                | Default | What it does                                                                            |
| ------------------------------------- | ------- | --------------------------------------------------------------------------------------- |
| **Read prices the page parsers miss** | On      | AI reads the price from the product page when the parsers find none.                    |
| **Resolve check errors**              | On      | AI works a failing page step by step: cookie banners, pop-ups, variants, slow content.  |
| **The model reads images**            | Off     | Lets AI read a price from a screenshot. Needs a vision model.                           |
| **Find pages that moved**             | On      | When a link leads to a missing or wrong page, AI searches the same store for the knife. |
| **Use new links without asking**      | Off     | Moves the source to the new link right away when it shows the exact model number.       |
| **Keep the tracked variant**          | On      | Ignores another variant's price when the page shows a different variant than tracked.   |
| **Retry after a bot check**           | On      | Tries once more with fresh cookies. It never solves a bot check.                        |
| **Confirm price changes**             | On      | Checks a price change against the page before it notifies you.                          |
| **Spot-check page readings**          | On      | With **Unlimited** usage, double-checks parser readings and flags doubtful ones.        |
| **Pacing advisor**                    | On      | Reviews store statistics daily and may slow a store down, pause it, or set quiet hours. |

**AI activity** shows what AI did in the last 24 hours, with requests, tokens, failures, and the latest error.

Two more AI features live elsewhere:

- **Daily summary in the Inbox** — in **Settings → Notifications**. See [Inbox and notifications](inbox-and-notifications.md#price-drops--stock).
- **Other stores** — in **Settings → Price monitoring → Other stores**, AI searches Blade HQ, SMKW, DLT Trading, KnifeJoy, Northwest Knives, White Mountain Knives, and Amazon for your monitored knives. See [Find knives at other stores with AI](price-drops.md#find-knives-at-other-stores-with-ai).

For how each helper works and what it sends, see [Optional AI assistance](price-drops.md#optional-ai-assistance).

## Let AI supervise price monitoring

The **AI supervisor** looks over all of price monitoring and decides what needs attention: which knives to check first, which failing pages to retry with AI, which knives to watch closely near a target price, and when a store should rest. Set it in **Settings → Price monitoring → AI assistance → AI supervisor**:

| Mode        | What it does                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------------- |
| **Off**     | The default. AI does not supervise.                                                                 |
| **Observe** | AI plans what it would do and records it, without changing anything. A safe way to try it.          |
| **Act**     | AI carries out its plan within fixed limits, and may leave advice or yes/no questions in the Inbox. |

The supervisor runs after price or stock changes and on a regular schedule; **Run now** starts a run at once. It can change the order of checks but never their pace, never solves a bot check, and never sees product links, notes, or keys.

Follow it on **Price Drops**: the **AI supervisor** strip shows its mode and latest summary, and the **Supervisor** tab lists every run with its actions. See [Let AI supervise monitoring](price-drops.md#let-ai-supervise-monitoring) for every action and limit.

## Pick a model

- Chat works best with a model that supports function calling (tool use), such as most GLM, Kimi, DeepSeek, Qwen, and GPT models.
- Reading prices works with small models. For a small local model, lower **Page size AI reads** to about 8–16 KB; models with a large context handle 200–500 KB.
- Models that reason before answering (GLM, DeepSeek R1, Qwen3) are detected on their first slow or cut-off answer and get more room: **Answer limit for reasoning models**, 16,384 tokens by default.

## Related

- [Ask about your vault in Chat](chat.md) — use the connection to ask questions.
- [Watch market prices with Price Drops](price-drops.md) — the full price monitoring guide.
- [Model Context Protocol (MCP)](../reference/mcp.md) — connect an outside AI client, such as Claude Desktop, instead.
