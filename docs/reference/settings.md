# Settings

Every BladeVault setting lives in **Settings**, opened from the gear in the footer. This page lists each tab, what it controls, its defaults, and where to read more. Changes save as soon as you make them.

Some tabs and options need the BladeVault server (desktop app, Docker, Helm, or a source checkout) and do not appear in the static web app: price monitoring, notifications about prices, AI, and Google Drive backup.

## Local storage

Where the vault lives. See [Your data](data.md).

| Option                       | What it does                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| **Data folder**              | The active vault folder. **Change…** moves it (desktop app only).                          |
| **Move existing local data** | On: copy the current vault to the new folder. Off: open or start the vault in that folder. |
| **Launch folder**            | The folder saved for the next launch.                                                      |
| **Data directory source**    | Shown when `BLADEVAULT_DATA_DIR` sets the folder; folder controls are then disabled.       |
| **Docker host mount**        | In a container, the host folder behind the data path, when known.                          |

The tab also offers to capture source-page screenshots for older records. See [Capture source pages](../guides/capture-sources.md).

## App lock

A password screen for new sessions and launches. Off by default. **Lock now**, **Change password**, and **Disable lock** appear once it is on. App lock is not encryption: the collection itself stays readable on disk. See [Optional App lock](data.md#optional-app-lock).

## Backup & Restore

| Option                        | What it does                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------- |
| **Back up to Google Drive**   | Uploads the vault to your own Google Drive after you connect it.                                  |
| **Back up automatically**     | Off by default. Backs up to every connected cloud (Google Drive, then Dropbox) once edits settle. |
| **Restore from Google Drive** | Replaces the local vault with the Drive backup.                                                   |
| **Download full backup**      | **Download ZIP** saves a ZIP of the whole vault: database, settings, history, and images.         |
| **Restore from local ZIP**    | Checks a ZIP, shows what it holds, saves a safety copy, then replaces the vault.                  |

See [Back up and restore your vault](../guides/back-up-and-restore-your-vault.md) and [Cloud backup](cloud-backup.md).

## Appearance

| Option                       | Default                      | What it does                                                                             |
| ---------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------- |
| **Style**                    | Classic                      | One of twelve styles, from Classic to Bench.                                             |
| **Color mode**               | Light                        | Light or dark. Lumen, Espresso, Atrium, and Bench are light only; Phosphor is dark only. |
| **Start page**               | Insights                     | Insights, Studio, Collection, Wishlist, or Price Drops.                                  |
| **Measurement units**        | Imperial                     | Imperial (in, oz), Metric (mm, g), or Both.                                              |
| **Time format**              | 12-hour                      | 12-hour or 24-hour.                                                                      |
| **Keep pinned knives first** | On                           | Pinned knives lead Insights, Collection, and Compare.                                    |
| **Notifications**            | Inbox + pop-up               | **Inbox + pop-up** or **Inbox only**, which also hides achievement celebrations.         |
| **Card fields**              | Blade style, handle material | The details shown on collection cards, including **Care status** and **Market price**.   |
| **Pinned item fields**       | Steel, blade length          | The details under pinned knives in the sidebar.                                          |

See [Customize cards and collection appearance](../guides/customize-appearance.md).

## Notifications

What reaches the Inbox, pop-ups, and system notifications.

| Section                     | Options and defaults                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Carry log**               | **Ask what I'm carrying** on.                                                                                                                                 |
| **In-app pop-ups**          | Pop-ups for **Prices and stock**, **Care reminders**, and **System messages** on.                                                                             |
| **Price drops & stock**     | **Price drops** on, **Price increases** off, **Out of stock** off, **Back in stock** on, **Minimum change** 5%, **Daily summary in the Inbox** on (needs AI). |
| **Knives off the Wishlist** | **Notify only about a super sale** at 50% below regular price (20–90).                                                                                        |
| **Maintenance reminders**   | **Show care reminders** on, **“Due soon” window** 14 days.                                                                                                    |
| **System notifications**    | Achievement celebrations and Inbox messages, Google Drive backup and restore messages, and **Desktop notifications for price drops** (desktop app, off).      |

See [Inbox and notifications](../guides/inbox-and-notifications.md).

## Custom fields

Add your own **text**, **number**, or **date** fields to every knife, then show them on cards and filter by them. See [Add and manage custom fields](../guides/custom-fields.md).

## Maintenance

| Option                            | Default                                                                          |
| --------------------------------- | -------------------------------------------------------------------------------- |
| **Default intervals**             | Sharpening 90 days, cleaning 60, lubrication 180. Each kind can be switched off. |
| **Stropping counts as edge care** | On                                                                               |
| **Skip sold knives**              | On                                                                               |
| **Per-knife intervals**           | Shown when a knife has its own intervals; resets them.                           |

See [Log maintenance and sharpening](../guides/log-maintenance.md#set-the-intervals).

## Price monitoring

| Section              | Options and defaults                                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Price monitoring** | **Check prices automatically** on, **Skip sold knives** on, **Don’t notify when the official site is out of stock** off, **What to monitor**: Wishlist only.     |
| **Schedule**         | **Check each link** every 24 hours (6, 12, or 24), **Pause between requests to a store** 60 seconds (30–3,600), **Check long out-of-stock pages once a day** on. |
| **Stores**           | Each store's status and pace, with **Check now**, pause, and reset controls.                                                                                     |
| **AI assistance**    | **Use AI** off. Usage limits, helpers, and the **AI supervisor** (Off). See [Set up AI](../guides/ai-setup.md).                                                  |
| **Other stores**     | **Look for knives at other stores** off; Blade HQ on, the other stores off.                                                                                      |
| **Desktop app**      | **Keep running in the background** (desktop app).                                                                                                                |

See [Price Drops quickstart](../guides/price-drops-quickstart.md) and [Watch market prices with Price Drops](../guides/price-drops.md).

## Achievements

**Enable achievements**, **Show secret achievements** (listed as “???” until unlocked), and **Reset achievements** (clears every unlock; knives and history are untouched). See [Earn achievements](../guides/achievements.md).

## AI / MCP

| Section                                    | Options and defaults                                                                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| **Access**                                 | **Enable MCP access** on, **Write access** off, **Token** for HTTP clients.                                                  |
| **Image downloads**                        | **Allowed hosts only** off: MCP may download photos from any https host.                                                     |
| **Claude Code** / **Claude Desktop**       | A command to copy, and a one-click **Connect** in the desktop app.                                                           |
| **Activity**                               | What MCP clients read and changed, and when.                                                                                 |
| **AI connection for price drops and chat** | **Base URL**, **API key**, **Custom headers**, **Model**, **Test connection**.                                               |
| **Chat**                                   | **Chat model**, **Tool mode** Auto, **Chat requests per day** 100, **Chat tokens per day** 1,000,000, **Test tool calling**. |

See [Set up AI](../guides/ai-setup.md), [Ask about your vault in Chat](../guides/chat.md), and [MCP](mcp.md).

## About

The installed **Version**, **Update status** (desktop app), **Repository**, and **License**. Under **Print**, **Print Report** opens a printable collection report, which you can save as PDF.

## Related

- [Keyboard shortcuts](keyboard-shortcuts.md)
- [FAQ and troubleshooting](faq.md)
- [Your data](data.md)
