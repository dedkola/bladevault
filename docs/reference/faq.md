# FAQ and troubleshooting

Short answers to common questions, with links to the full guides.

## General

### Do I need an account?

No. BladeVault runs on your own computer or server and stores the vault in a local SQLite database with your photos. An account is needed only for optional extras you choose: your own Google account for [Google Drive backup](cloud-backup.md), and an AI provider if you [set up AI](../guides/ai-setup.md) with a hosted model.

### Where is my data?

In `~/BladeVault/data` for the desktop app (`%USERPROFILE%\BladeVault\data` on Windows), or in the folder you mount for Docker and Helm. **Settings → Local storage** shows the active folder. See [Your data](data.md).

### Why is a page missing in my browser version?

The static web app is a preview that keeps its data in the browser tab. It has no server, so it has no price monitoring, Wishlist, Chat, AI, MCP, URL import, App lock, or file backups. Install the [desktop app](../installation/desktop.md) or run [Docker](../installation/docker.md) for everything.

### Can I use BladeVault on an iPhone or iPad?

Yes, through a self-hosted instance. Run BladeVault with [Docker](../installation/docker.md) or [Helm](../installation/helm.md) on a computer or server at home, then open `http://<SERVER_IP>:5500` in Safari on the iPhone or iPad. Turn on [App lock](data.md#optional-app-lock) when others share that network. There is no separate iOS app.

### Is App lock encryption?

No. App lock is a password screen for new sessions. The password is stored in plain text in the database, and the collection itself is not encrypted. Protect the data folder and backups as you would any other private file. See [Optional App lock](data.md#optional-app-lock).

## Adding knives

### A store blocks the import. What can I do?

Use **Interact with page** under the link field to pass the check in a browser window, then **Continue**. In the desktop app, **Open in BladeVault browser** works when the check keeps repeating. You can also save the product page from your own browser and import that file, or [add the knife manually](../guides/add-knife-in-manual-mode.md). See [When a retailer blocks the import](../guides/add-knife-to-collection.md#when-a-retailer-blocks-the-import).

### I added the same knife twice.

Search for its model number with `/model` in global search to find both records, then delete the one you don't need from its page. See [Update a saved knife](../guides/update-a-saved-knife.md). An MCP client can also list possible duplicates; it never deletes them on its own.

## Prices

### Why does a knife show no price?

Price monitoring needs a store link. Check that the knife has a **Source URL** or another store under **Market → Manage sources**, that it is covered by **What to monitor** (the Wishlist only, by default), and that it is not sold while **Skip sold knives** is on. A new store gets its first check when its store's turn comes; **Check now** moves it to the front. See [Price Drops quickstart](../guides/price-drops-quickstart.md).

### What does “Needs attention” mean?

A store page failed several checks, showed a bot check, or AI doubts the price it read. Select **Solve** or **Fix** to open the page in a browser window and settle it yourself, or use **Later**, **Pause**, or **Remove**. See [Fix pages that need attention](../guides/price-drops.md#fix-pages-that-need-attention).

### Why are prices checked so slowly?

On purpose. BladeVault sends each store one request at a time, waits **Pause between requests to a store** (60 seconds by default) between them, and respects the store's robots.txt crawl delay, so stores don't block you. Many links at one store take longer than the interval; select the status line on Price Drops to see the slowest store. See [How checks are scheduled](../guides/price-drops.md#how-checks-are-scheduled).

### I get too many (or too few) price notifications.

Raise or lower **Minimum change** (5% by default) in **Settings → Notifications**, set a **Target price** or **Mute this knife** on a knife's **Market** tab, or turn off **Price increases** and **Out of stock**. See [Inbox and notifications](../guides/inbox-and-notifications.md).

### Do prices keep updating when I close the desktop app?

Only with **Settings → Price monitoring → Desktop app → Keep running in the background** on. BladeVault then stays in the menu bar or system tray. Otherwise, overdue pages are checked at the normal pace the next time it starts.

## Backups

### How do I move my vault to another computer?

Download a full backup ZIP in **Settings → Backup & Restore** and restore it on the other computer, or back up to Google Drive on one and restore on the other. See [Move a vault to another device](../guides/back-up-and-restore-your-vault.md#move-a-vault-to-another-device).

### What does a backup leave out?

The Google Drive sign-in, the AI API key, and store cookies stay in a private folder next to the vault and are never in a backup. Set them again after a restore. See [Local backup and restore](data.md#local-backup-and-restore).

### I forgot my App lock password.

Stop BladeVault, remove the password from the database, and set a new one. See [Optional App lock](data.md#optional-app-lock) for the exact steps.

## AI and MCP

### Does BladeVault send my collection to an AI service?

Only when you connect one, and only what a feature needs. Notes, photos, and keys are never sent. A local model with Ollama or LM Studio keeps everything on your computer. See [Set up AI](../guides/ai-setup.md).

### Can an AI client change my collection?

Not by default. MCP is read-only until you turn on **Write access** in **Settings → AI / MCP**, and every change is previewed first. See [MCP](mcp.md).

## Related

- [Settings reference](settings.md)
- [Keyboard shortcuts](keyboard-shortcuts.md)
- [Quickstart](../quickstart.md)
