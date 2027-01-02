# Price Drops quickstart

Set up price monitoring in a few minutes: choose which knives to watch, give them stores, and decide what should notify you. Everything here has defaults that work, so you can stop after any step. The full details are in [Watch market prices with Price Drops](price-drops.md).

Price monitoring needs the BladeVault server: it works in the desktop app, Docker, Helm, and a source checkout, but not in the static web app.

## What BladeVault does for you

- Checks each store page of a monitored knife on a schedule, one request at a time per store, and records every price and stock change.
- Shows the best price, the cheapest stores, and a chart per store on **Price Drops**, the **Wishlist**, and each knife's **Market** tab.
- Sends an **Inbox** message when a price drops or a knife comes back in stock.

Nothing is sent to an AI service unless you turn on AI. Price monitoring works fully without it.

## 1. Choose what to monitor

1. Open **Settings → Price monitoring**. **Check prices automatically** is on by default.
2. Under **What to monitor**, choose:
   - **Wishlist only** (the default) — only knives on your [Wishlist](wishlist.md).
   - **Everything, Wishlist first** — the Wishlist, then the rest of the collection about once a day.
   - **Wishlist + selected knives** — the Wishlist plus knives you pick in the list; picked knives off the Wishlist notify only about a super sale.
3. Under **Schedule**, set **Check each link** to every 6, 12, or 24 hours (24 by default).

Sold knives are skipped while **Skip sold knives** is on.

## 2. Give each knife its stores

A knife's product link (**Source URL**) becomes its first store automatically. To compare more stores:

1. Open the knife and select the **Market** tab.
2. Select **Manage sources**.
3. Paste a product page into **Add store URL** and select **Add**. Repeat for up to 10 stores, including Amazon.

A new store is checked when its store's turn comes. Select **Check now** to move it to the front of that store's queue.

## 3. Decide what notifies you

Open **Settings → Notifications → Price drops & stock**:

| Setting             | Default | What it does                                           |
| ------------------- | ------- | ------------------------------------------------------ |
| **Price drops**     | On      | A store lowered the price.                             |
| **Price increases** | Off     | A store raised the price.                              |
| **Out of stock**    | Off     | No store you monitor has the knife any more.           |
| **Back in stock**   | On      | A store has the knife again after every store was out. |
| **Minimum change**  | 5%      | Smaller moves don't notify and show as unchanged.      |

For one knife, open its **Market** tab and use **Alerts for this knife**:

- **Target price** — notify only when the price reaches what you want to pay.
- **Only below regular price** — notify only when the price is under the knife's regular price.
- **Mute this knife** — keep checking, but send no messages.

## 4. Read the results

- **Price Drops** in the main navigation lists every monitored store. Use the tabs: **↓ Down** for what is cheaper now, **↑ Up**, **Out of stock**, and **Needs attention** for pages that could not be read.
- A knife's **Market** tab shows its best price now, the lowest and highest seen, and a chart with each store as its own line.
- The **Wishlist** groups your Wishlist knives into **On sale now**, **Regular price**, **Above regular**, and **Out of stock**.

## Optional next steps

- **Fix pages that need attention.** A store may block checks or move its page. See [Fix pages that need attention](price-drops.md#fix-pages-that-need-attention).
- **Let AI help.** Connect an AI model to read prices the parsers miss, find knives at other stores, and supervise monitoring. See [Set up AI](ai-setup.md).
- **Keep checking with the window closed.** In the desktop app, turn on **Keep running in the background**. See [Keep checking with the desktop app closed](price-drops.md#keep-checking-with-the-desktop-app-closed).
- **Get system notifications.** Turn on **Desktop notifications for price drops** in **Settings → Notifications**. See [Inbox and notifications](inbox-and-notifications.md).
- **Export history.** Select **Export CSV** on the **Market** tab, or the download button on Price Drops for every knife.

## Related

- [Watch market prices with Price Drops](price-drops.md) — every setting and how checks are scheduled.
- [Plan purchases with the Wishlist](wishlist.md) — the list that price monitoring checks first.
- [Model Context Protocol (MCP)](../reference/mcp.md#price-monitoring-tools) — read and change price monitoring from an AI client.
