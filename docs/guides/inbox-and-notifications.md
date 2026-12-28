# Inbox and notifications

The **Inbox** collects everything BladeVault wants to tell you: price drops and restocks, care reminders, achievements, and system messages such as a finished Google Drive backup or a note from the AI supervisor. This page explains where messages appear and how to choose which ones you get.

## Open the Inbox

Select **Inbox** in the main navigation, or the bell icon. The number on it is how many messages are unread.

Filter the list with the tabs at the top:

- **All**, **Maintenance**, **Prices**, **System**, and **Achievements** show every message or one kind.
- **Open** holds what still needs you, **Snoozed** what you put off, and **Done** what you dismissed or what resolved on its own. Messages stay under **Done** for 90 days.

**Mark all read** and, under **Prices**, **Dismiss all** act on every open message at once. To bring a dismissed message back, find it under **Done** and select **Move back to inbox**.

## What each kind of message does

| Kind             | Arrives when                                                                                                           | You can                                                                                    |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Prices**       | A store's price drops or rises, or a knife sells out or comes back in stock.                                           | Open the knife's **Market** tab or the store page, **Snooze**, mute the store, or dismiss. |
| **Maintenance**  | A knife is due for care soon or overdue.                                                                               | **Log … today**, **Snooze**, or dismiss.                                                   |
| **System**       | A Google Drive backup finished or failed, a restore finished, AI left a note, or BladeVault asks what you carry today. | Answer a question, open the knife, **Back up now** after a failed backup, or dismiss.      |
| **Achievements** | You unlock an achievement.                                                                                             | Read it, or dismiss it.                                                                    |

Messages update themselves instead of piling up. A further drop at the same store updates its message and marks it unread again; a price that goes back up closes an open drop; logging the care any other way resolves a care reminder. See [Get notified in the Inbox](price-drops.md#get-notified-in-the-inbox) and [Use the Inbox](log-maintenance.md#use-the-inbox) for the details.

**Snooze** hides a message until tomorrow, in 3 days, a week, or a month. It comes back unread.

### Questions from the AI supervisor

With the [AI supervisor](ai-setup.md#let-ai-supervise-price-monitoring) in **Act** mode, AI may leave advice or ask a yes/no question under **System**, such as **Set $89 target** / **No thanks**, **Watch closely** / **Not now**, **Keep listing** / **Pause listing**, or **Use new link** / **Keep old link**. Your answer acts like the knife's own controls. Questions you don't answer close after a week.

### What are you carrying today?

Once a day the Inbox asks what you carry. The question comes when you first open BladeVault that day or come back to a window that stayed open. If the window stays on screen untouched, it comes at 10:00. You can answer in the pop-up, in the bell's panel, or in the Inbox:

- Select one or more knives. The ones you carried lately come first, and a combination you often carry has its own button.
- Search under **Another knife…** for any other knife you own.
- Select **Done** when all your knives are picked, or **Not carrying today** to close the question without logging a knife.

Every pick is saved at once in your [carry log](carry.md), and the question stays open until **Done**. To change the answer later, open **Carry**. The question doesn't come if you already logged a knife that day, and an unanswered one is replaced by the next day's.

## Choose what notifies you

Open **Settings → Notifications**. Every change saves at once.

### Price drops & stock

| Setting                        | Default | What it does                                                                                      |
| ------------------------------ | ------- | ------------------------------------------------------------------------------------------------- |
| **Price drops**                | On      | A store lowered the price.                                                                        |
| **Price increases**            | Off     | A store raised the price.                                                                         |
| **Out of stock**               | Off     | No store you monitor has the knife in stock any more.                                             |
| **Back in stock**              | On      | A store has the knife again after every store was out.                                            |
| **Minimum change**             | 5%      | Smaller price moves don't notify. Set 0 to be told about every change.                            |
| **Daily summary in the Inbox** | On      | With AI connected, one short AI-written price summary a day under **System**. Needs AI turned on. |

These settings apply to the knives in **What to monitor** (the Wishlist by default). For one knife, use **Alerts for this knife** on its **Market** tab: **Mute this knife**, **Target price**, or **Only below regular price**. See [Alerts for one knife](price-drops.md#alerts-for-one-knife).

### Knives off the Wishlist

When **What to monitor** is **Everything, Wishlist first**, knives outside the Wishlist notify only about a super sale. With **Wishlist + selected knives**, the same applies to the chosen knives that are not on the Wishlist: **Notify only about a super sale** sets how far below the regular price that is (50% by default, from 20 to 90), or when a knife reaches its own target price.

A knife you bought in the last 30 days also notifies when a store sells it for less than you paid. See [Cheaper than you paid](price-drops.md#cheaper-than-you-paid).

### Maintenance reminders

- **Show care reminders** turns on due badges, the **Care** filter, care messages in the Inbox, and the **Care status** card on Insights.
- **“Due soon” window** sets how many days before the deadline a knife counts as due soon (14 by default).

The intervals themselves are in **Settings → Maintenance**. See [Get care reminders](log-maintenance.md#get-care-reminders).

### Carry log

**Ask what I'm carrying** turns the daily carry question on or off. It is on by default.

### In-app pop-ups

New messages slide in at the top right of the window and stay until you close them. To keep them in the Inbox only, open **Settings → Appearance → Notifications** and choose **Inbox only** instead of **Inbox + pop-up**; this also turns off on-screen achievement celebrations. To quiet just one kind, turn pop-ups off for **Prices and stock**, **Care reminders**, or **System messages** here. All are on by default.

### System notifications

- **Celebrate achievements on screen** and **Achievement Inbox messages** control how unlocks are announced.
- **Google Drive backup finished** and **Restored from Google Drive** add a note to the Inbox after a backup or a restore.
- **Desktop notifications for price drops** (desktop app, off by default) shows price drops and restocks as system notifications while the BladeVault window is hidden, minimized, or closed to the tray. Several at once arrive as one summary. Nothing is shown while App lock is locked.

## Related

- [Price Drops quickstart](price-drops-quickstart.md) — set up the price checks that create price messages.
- [Log maintenance and sharpening](log-maintenance.md) — the care log behind maintenance reminders.
- [Earn achievements](achievements.md) — badges, ranks, and achievement settings.
- [Settings reference](../reference/settings.md) — every setting on one page.
