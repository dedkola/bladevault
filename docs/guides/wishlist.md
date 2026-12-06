# Plan purchases with the Wishlist

The **Wishlist** is a shortlist of knives you plan to buy. It shows each knife's best store price against its regular price, groups the list by deal, and tells price monitoring which knives to check first. Open **Wishlist** in the main navigation.

The Wishlist needs the BladeVault server: it works in the desktop app, Docker, Helm, and a source checkout, but not in the static web app.

## Add knives to the Wishlist

A Wishlist entry points at a knife record in your vault, so create the knife first ([from a product URL](add-knife-to-collection.md) or [manually](add-knife-in-manual-mode.md)). A product link on the record gives price monitoring its first store. Then add it in any of these ways:

- On the knife's page, select **Wishlist**. The button changes to **On wishlist**; select it again to take the knife off.
- In the Modern-layout inspector, select **Wishlist** (it reads **Wishlisted** once added).
- On the Wishlist page, select **Add to wishlist**, search by name, brand, steel, or model number, and select **Add** next to each knife.
- In **Collection**, select several knives and choose **Add to wishlist** in the selection bar. Only knives that are not on the Wishlist yet are added.

To remove a knife, select the **×** on its Wishlist row or the **On wishlist** button on its page. Removing a knife from the Wishlist never deletes the knife or its price history.

## Knives you don't own yet

A knife on the Wishlist still counts as part of your collection unless you mark it as a **planned purchase**. Planned purchases stay on the Wishlist and in Price Drops, with monitoring and store search as usual, but are left out of collection totals, Insights, achievements, care reminders and the collection history until you buy them.

- **Add one:** on the Wishlist page, select **Add to wishlist**, then **New knife you plan to buy**. Or, in the Add form, choose **Wishlist only** under **Ownership**.
- **Change an existing knife:** edit it and choose **Wishlist only** or **In my collection** under **Ownership**. A sold knife can't be a planned purchase.
- **Wishlists made before this:** the Wishlist page offers **Choose knives** to mark the ones you haven't bought yet. **Dismiss** hides the offer.
- **Bought it:** select the bag button on its Wishlist row, or **Bought it** on its page. Enter the price you paid and the date. The knife moves into your collection on that date, leaves the Wishlist, and keeps its store links and price history.

A planned purchase can't just be taken off the Wishlist, so it can't get lost: the **×** asks whether to move it into your collection or delete it.

Planned purchases are hidden from **Collection** by default. To list them there too, marked **Wishlist**, turn on **Settings → Appearance → Show wishlist items in Collection**. They still don't count toward totals, Insights or achievements, and an **Ownership** filter (**Owned** or **Wishlist**) appears in the collection filters. Global search always finds them.

The **Wishlist** link in the navigation shows how many Wishlist knives are on sale now.

## Read the Wishlist page

From top to bottom the page shows:

- **Summary** — **All of it today** (what every Wishlist knife costs at its best price now), **On sale now** (how much you save on the knives below their regular price), and **Price Drops watches** (how many Wishlist knives price monitoring covers, and how many store pages it checks).
- **Best deals** — up to three cards for the biggest discounts: **Best deal right now**, **2nd best deal**, and **3rd best deal**. Select a card to see its store prices on Price Drops.
- **Deal groups** — every knife sorted into one of these groups, biggest discount first:

| Group                  | Meaning                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------- |
| **On sale now**        | The best in-stock store price is below the knife's regular price.                  |
| **Regular price**      | The best price is within half a percent of the regular price.                      |
| **Above regular**      | Stores ask more than the regular price, so it is better to wait.                   |
| **Out of stock**       | No store you monitor has the knife in stock; BladeVault watches for a restock.     |
| **No store price yet** | The knife has no store link yet, or none has been checked. Add a store to compare. |

With knives from two or more brands, brand tabs above the first group filter the page by brand.

### One Wishlist row

Each row shows:

- The knife's name (opens its **Market** tab), a chart button that opens it on **Price Drops**, and the store count, such as **3 of 6 stores**, which lists every store and what [Other stores](price-drops.md#find-knives-at-other-stores-with-ai) found there.
- Badges: **On sale −20%**, **+5% above regular**, **90-day low** (the price is at its lowest in-stock price of the last 90 days), a recent drop such as **↓ 12% 2 d**, **Back in stock**, or **Out of stock**.
- The best price, with the regular price crossed out and **save** the difference when it is on sale, and the **90-day** range the price moved in.
- The three cheapest stores with their prices, each linking to its store page, and **+N more** for the rest.
- A price chart of the best store price since the knife was first tracked, with a dot for each store reading. Above it, how far the price is from your regular price and the **Last move**.

The **regular price** is the **Price** stored in the knife's specifications. Store prices never change it. Prices in another currency than the regular price are not compared.

## Let the Wishlist drive price monitoring

**Settings → Price monitoring → What to monitor** is set to **Wishlist only** by default, so scheduled checks cover the Wishlist, including knives you add later. Choose **Everything, Wishlist first** to also check the rest of the collection about once a day after the Wishlist. See [Which knives are monitored](price-drops.md#which-knives-are-monitored).

To get more prices for a Wishlist knife:

1. Open the knife's **Market** tab and select **Manage sources**.
2. Paste another store's product page in **Add store URL** and select **Add**. A knife can have up to 10 stores.
3. Optional: turn on [Other stores](price-drops.md#find-knives-at-other-stores-with-ai) so AI looks for the knife at Blade HQ and other stores for you.

To be told only about a price you would pay, set a **Target price** under **Alerts for this knife** on the knife's **Market** tab. See [Alerts for one knife](price-drops.md#alerts-for-one-knife).

## After you buy a knife

The Wishlist does not track ownership. When a Wishlist knife arrives, take it off the Wishlist, and update its record if you paid a different price. If you keep it on the Wishlist, price monitoring keeps checking it.

## Related

- [Price Drops quickstart](price-drops-quickstart.md) — set up price monitoring in a few minutes.
- [Watch market prices with Price Drops](price-drops.md) — the full guide to stores, checks, and alerts.
- [Inbox and notifications](inbox-and-notifications.md) — choose which price changes notify you.
