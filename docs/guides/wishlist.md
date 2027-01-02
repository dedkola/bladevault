# Plan purchases with the Wishlist

The **Wishlist** is a shortlist of knives you plan to buy. It shows each knife's best store price against its regular price, groups the list by deal, and tells price monitoring which knives to check first. Open **Wishlist** in the main navigation.

The Wishlist needs the BladeVault server: it works in the desktop app, Docker, Helm, and a source checkout, but not in the static web app.

## Add knives to the Wishlist

A Wishlist entry points at a knife record in your vault, so create the knife first ([from a product URL](add-knife-to-collection.md) or [manually](add-knife-in-manual-mode.md)). A product link on the record gives price monitoring its first store. Then add it in any of these ways:

- On the knife's page, select **Wishlist**. The button changes to **On wishlist**; select it again to take the knife off.
- In the Modern-layout inspector, select **Wishlist** (it reads **Wishlisted** once added).
- On the Wishlist page, select **Add to wishlist**, search by name, brand, steel, or model number, and select **Add** next to each knife.
- In **Collection**, select several knives and choose **Add to wishlist** in the selection bar. Only knives that are not on the Wishlist yet are added.

A knife you add to the Wishlist counts as not bought yet: it becomes a [planned purchase](#knives-you-dont-own-yet) and leaves your collection until you mark it as bought. A sold knife stays sold. Select **Undo** in the message that appears right after adding to put the knife back in your collection.

Removing a knife from the Wishlist never deletes the knife or its price history. A planned purchase can't just be taken off the Wishlist (see below). A knife that still counts as owned, such as one added before planned purchases existed, comes off with the **×** on its Wishlist row or the **On wishlist** button on its page.

## Knives you don't own yet

Knives on the Wishlist are **planned purchases**. They stay on the Wishlist and in Price Drops, with monitoring and store search as usual, but are left out of collection totals, Insights, achievements, care reminders and the collection history until you buy them.

- **Add one:** add any knife to the Wishlist, or on the Wishlist page select **Add to wishlist**, then **New knife you plan to buy**. Or, in the Add form, choose **Wishlist only** under **Ownership**.
- **Change an existing knife:** edit it and choose **Wishlist only** or **In my collection** under **Ownership**. Choose **In my collection** for a knife you already own but want on the Wishlist, for example to watch its price. A sold knife can't be a planned purchase.
- **Wishlists made before this:** knives already on the Wishlist keep counting as owned. The Wishlist page offers **Choose knives** to mark the ones you haven't bought yet. **Dismiss** hides the offer.
- **Bought it:** select the bag button on its Wishlist row, or **Bought it** on its page. Enter the price you paid and the date. The knife moves into your collection on that date, leaves the Wishlist, and keeps its regular price, store links and price history. If you already owned it, select **Already own it** instead, so its added date doesn't change. See [After you buy a knife](#after-you-buy-a-knife).

A planned purchase can't just be taken off the Wishlist, so it can't get lost: the **×** asks whether to move it into your collection as bought, put it back with **Already own it**, or delete it. **Already own it** is for a knife you added to the Wishlist but already have: it returns to your collection with its added date and price unchanged and leaves the Wishlist.

Planned purchases are hidden from **Collection** by default. To list them there too, marked **Wishlist**, turn on **Settings → Appearance → Show wishlist items in Collection**. They still don't count toward totals, Insights or achievements, and an **Ownership** filter (**Owned** or **Wishlist**) appears in the collection filters. Global search always finds them.

The **Wishlist** link in the navigation shows how many Wishlist knives are on sale now.

## Read the Wishlist page

From top to bottom the page shows:

- **Best deals** — up to three cards for the biggest discounts: **Best deal right now**, **2nd best deal**, and **3rd best deal**. A card names the cheapest store and how long ago its price was seen. Select a card to see its store prices on Price Drops.
- **Summary** — **All of it today** (what every Wishlist knife costs at its best price now), **On sale now** (how much you save on the knives below their regular price), and **Price Drops watches** (how many Wishlist knives price monitoring covers, and how many store pages it checks).
- **New since …** — the knives whose best price or stock changed since your last visit. See [What changed since your last visit](#what-changed-since-your-last-visit).
- **Deal groups** — every knife sorted into one of these groups, biggest discount first:

| Group                  | Meaning                                                                         |
| ---------------------- | ------------------------------------------------------------------------------- |
| **On sale now**        | The best in-stock store price is below the knife's regular price.               |
| **Regular price**      | The best price is within half a percent of the regular price.                   |
| **Above regular**      | Stores ask more than the regular price, so it is better to wait.                |
| **Out of stock**       | No store you monitor has the knife in stock; BladeVault watches for a restock.  |
| **No store price yet** | No store shows a price: the knife has no store link yet, or none has been read. |

With knives from two or more brands, brand tabs above the first group filter the page by brand. The **Any store** menu beside them plans [an order from one store](#order-from-one-store).

### What changed since your last visit

The strip below the summary compares each knife's best in-stock price now with its best price when you last opened the page. Each knife appears once, however many of its stores changed: price drops first, then knives **Back in stock**, price rises, and **Sold out** knives. Under the price is the store behind the change, such as **at Amazon** or **Blade HQ sold out**. Select a knife to see its store prices on Price Drops.

- Price changes under 2% are left out, and so are changes at a store that doesn't affect the knife's best price. A price that moved and came back is not news.
- The strip clears itself. A new visit starts when you open the page after more than an hour away, so the news stays while you come and go.
- When nothing changed, the strip is one line. Select **Last 7 days** there to see the changes of the past week.
- The time of your last visit is kept in your vault, so it is shared by every device that opens the same BladeVault server.

### Order from one store

To see what you could buy in a single order, open **Any store** above the first group and choose a store. The menu lists the stores that have your Wishlist knives in stock, with how many each has and how much more they cost there than at their best prices.

With a store chosen:

- The page lists only the knives that store has in stock, at its price: first **Best price here**, then **Cheaper elsewhere**, where each row says how much more the store asks and which store is cheapest. **Summary**, **Best deals** and the brand tabs follow the store too.
- A bar at the bottom shows what the knives cost together and how much that is over buying each one at its best price. It says how many of those prices are older than three days, so you can check them before you order. A knife priced in another currency than the rest of the list stays on the page but not in the total, and the bar says so.
- Tick knives to count only those. With nothing ticked, the bar counts every knife on the page. **Clear** removes the ticks, and so does choosing another store.
- **Not in this order** under the list names the knives left out: for example those that are sold out there, have no price now, or are sold only as another variant.

BladeVault doesn't know shipping or tax, so the total leaves them out. Choose **Any store** to go back to the full list.

### One Wishlist row

Each row shows:

- The knife, cut out of its first photo and standing tip up at the full height of the row. A photo with a dark, plain background is turned together with that background. When the photo doesn't show clearly how the knife lies, such as a busy scene, the row shows the small photo as it is.
- The knife's name (opens its **Market** tab), a chart button that opens it on **Price Drops**, and the store count, such as **3 of 6 stores**, which lists every store and what [Other stores](price-drops.md#find-knives-at-other-stores-with-ai) found there.
- Badges: **On sale −20%**, **+5% above regular**, **90-day low** (the price is at its lowest in-stock price of the last 90 days), a recent drop such as **↓ 12% 2 d**, **Back in stock**, or **Out of stock**.
- The variant: model number, steel, handle, and blade coating, so similar knives are easy to tell apart.
- **You own 1** (or more) when your collection already has another version of the same model. Select it to see those versions and open one. When the planned knife brings a steel or handle material you don't have yet, the row says so, such as **first in S35VN**.
- The best price, with the regular price crossed out and **save** the difference when it is on sale, and the **90-day** range the price moved in.
- The three cheapest stores with their prices, each linking to its store page, and **+N more** for the rest. The age beside each price, such as **2 h** or **4 d**, shows when the store last showed it; it is highlighted once it is older than three days.
- **Check now**, which queues a price check for all of the knife's stores. Each store still keeps its minimum time between checks, so a slow store can take a while to answer.
- A price chart of the best store price since the knife was first tracked, with a dot for each store reading. Above it, how far the price is from your regular price and the **Last move**.

When a store's page still opens but has shown no price for more than three days, its old price no longer counts as the best price: the next cheapest store takes its place, and the old price is listed crossed out as **no price**. It counts again as soon as the store shows a price.

The **regular price** is the **Price** stored in the knife's specifications. Store prices never change it. Prices in another currency than the regular price are not compared.

## Let the Wishlist drive price monitoring

**Settings → Price monitoring → What to monitor** is set to **Wishlist only** by default, so scheduled checks cover the Wishlist, including knives you add later. Choose **Everything, Wishlist first** to also check the rest of the collection about once a day after the Wishlist. See [Which knives are monitored](price-drops.md#which-knives-are-monitored).

To get more prices for a Wishlist knife:

1. Open the knife's **Market** tab and select **Manage sources**.
2. Paste another store's product page in **Add store URL** and select **Add**. A knife can have up to 10 stores.
3. Optional: turn on [Other stores](price-drops.md#find-knives-at-other-stores-with-ai) so AI looks for the knife at Blade HQ and other stores for you.

To be told only about a price you would pay, set a **Target price** under **Alerts for this knife** on the knife's **Market** tab. See [Alerts for one knife](price-drops.md#alerts-for-one-knife).

## After you buy a knife

Select **Bought it** on the knife's Wishlist row or page and enter the price you paid and the date. The knife moves into your collection and leaves the Wishlist. A knife on the Wishlist that already counts as owned only needs to come off the Wishlist; while it stays there, price monitoring keeps checking it.

**Price paid** is stored apart from the regular price, which stays as it was. It starts with the best price now, when price monitoring knows one; select a suggested price to fill it in, or leave it empty. Enter the price of the knife itself, without tax and shipping. The dialog shows how much you saved against the regular price.

Afterwards:

- The knife's **Details** tab has a **Purchase** section with the price paid, the regular price, what you saved, and the date. To add or correct the price paid, edit the knife: the field is under **Ownership**.
- For 30 days, price monitoring checks the knife as often as the Wishlist and tells you when a store sells it for less than you paid. See [Cheaper than you paid](price-drops.md#cheaper-than-you-paid).
- **Insights** adds what you paid and saved under **Total value**. The total itself keeps using regular prices.

## Related

- [Price Drops quickstart](price-drops-quickstart.md) — set up price monitoring in a few minutes.
- [Watch market prices with Price Drops](price-drops.md) — the full guide to stores, checks, and alerts.
- [Inbox and notifications](inbox-and-notifications.md) — choose which price changes notify you.
