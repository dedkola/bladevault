# Your data

BladeVault is local-first: it works without an account or API key.

| Runtime                         | Default data location                                                       |
| ------------------------------- | --------------------------------------------------------------------------- |
| Source or installed desktop app | `~/BladeVault/data` (`%USERPROFILE%\BladeVault\data` on Windows)            |
| Docker or Podman                | `/app/data` inside the container; mount it to a host folder for persistence |
| Desktop development             | `~/.bladevault-desktop-dev/data`                                            |

The data directory contains `bladevault.sqlite` and local images. **Settings → Local storage** shows the active folder.

Set `BLADEVAULT_DATA_DIR` to choose a different directory for a source or container runtime. Without an explicit folder setting, BladeVault checks the default folder and legacy locations, including repo-local `data/bladevault.sqlite` and older macOS app folders, and uses the existing database with the most knives.

## Change the desktop data folder

The desktop app can move its local data folder from **Settings → Local storage** when the location is not managed by `BLADEVAULT_DATA_DIR`.

1. Next to **Data folder**, click **Change…**, then enter the full path or click **Choose** to select a folder.
2. Leave **Move existing data** on to move the current vault. Choose an empty folder outside the current data folder; it must not contain the current folder either.
3. Click **Save Folder**. BladeVault copies the data, switches to the new folder, removes the old files, and reloads the vault. If it cannot remove the old files, the status message explains this.
4. Check **Data folder** and open a saved knife to confirm that its record and images are available.

Uncheck **Move existing data** only when you want to switch to another folder without copying the current vault. BladeVault opens the vault already in that folder, or starts an empty one if the folder has no database. The original folder is left in place. **Launch folder** shows the path saved for future launches.

Folder changes are available only in the desktop app. For a source or container runtime, configure the path outside the app. When `BLADEVAULT_DATA_DIR` controls the folder, **Data directory source** identifies it and the folder controls are disabled. In a container, **Docker host mount** shows the host folder when that information is available; the active data path is still the path inside the container.

## Optional App lock

Open **Settings → App lock** to set a password for the local vault. App lock is off by default and works offline in the desktop app and Docker. Once enabled, new browser sessions and desktop launches show a password screen. Reloading stays unlocked for the current session; restarting the server requires the password again. Use **Lock now**, **Change password**, or **Disable lock** in the same panel.

This is a simple access lock. The password is stored as plain text in SQLite, and the collection is not encrypted. Full-vault backups include the lock setting; restoring one uses the backed-up password and clears existing unlock sessions. HTTP MCP clients need the existing MCP bearer token while App lock is enabled, including localhost clients. Local stdio MCP continues to use direct database access.

If you forget the password, stop BladeVault or its container and open `bladevault.sqlite` in the active data folder using a SQLite editor. Run this statement, then restart and set a new password:

```sql
DELETE FROM settings WHERE key = 'app_lock_password';
```

You can also change that setting's value directly to choose a replacement password.

## Local backup and restore

Open **Settings → Backup & Restore → Download ZIP** to save a portable full-vault backup without a cloud account. The archive includes the database, collection settings, Smart Collections, saved comparisons, history, and local images.

Use **Restore from local ZIP** in the same panel to validate an archive and review its contents before replacing the current vault. The restore permanently replaces the current data, so download a full backup first if you may need it again. The panel also offers **Print Report** to open the Overview for printing or saving as a PDF.

Saved comparisons are included in full-vault backups, but changing a comparison list does not trigger an automatic backup. When upgrading from before v1.2.0, the old comparison selection becomes **My comparison**.

For a manual filesystem backup, stop BladeVault and copy the whole data folder so the database and images stay together.

The Google Drive sign-in, the price AI key and store cookies live in the private `._bladevault-control` folder, which no archive includes. Vaults created by early versions that offered Cloudflare D1/R2 storage also kept that account's ID, API token and R2 access keys in the `settings` table. Nothing uses them any more, and BladeVault deletes those rows and compacts the database the next time it opens the vault, so backups taken after that no longer contain them. Backups made before the upgrade still do; delete old copies you no longer need and revoke those Cloudflare tokens if they are still active.

## Price history

Price monitoring stores its history in the same `bladevault.sqlite` file, so local and Google Drive backups include it:

| Table                 | What it holds                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| `price_sources`       | The store pages monitored for each knife, with their current status. Removed sources keep their rows.  |
| `price_snapshots`     | Observed prices and stock status. A new row starts only when the price or stock changes.               |
| `price_change_events` | Every price drop and increase, with the old and new price, the store, and the product URL at the time. |
| `stock_events`        | Every out-of-stock and back-in-stock change.                                                           |
| `price_notifications` | The Inbox **Prices** notifications. Closed ones are deleted after 90 days.                             |
| `price_check_log`     | Recent checks, including failures. Failures never enter the price history.                             |
| `price_discovery`     | What AI found at other stores for each knife (**Other stores**), and when it searches again.           |

Prices are stored as whole numbers in the currency's smallest unit (cents for USD) together with the currency code. The change and snapshot tables are permanent; deleting a knife deletes its sources, history, and notifications.

The optional AI API key for price monitoring is stored outside the database, in `price-ai-credentials.json` in the vault's private `._bladevault-control` folder, readable only by the BladeVault user. Backups never include it. Per-store cookies saved by price checks are kept there too. See [Watch market prices with Price Drops](../guides/price-drops.md).

## Related

- [Cloud backup](cloud-backup.md) — the optional off-machine copy.
- [Back up and restore your vault](../guides/back-up-and-restore-your-vault.md) — step-by-step ZIP and Google Drive backup workflows.
- [Docker and Podman](../installation/docker.md) — mounting `/app/data` to a host folder.
- [Kubernetes with Helm](../installation/helm.md) — the PVC that holds `/app/data`.
