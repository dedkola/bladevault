# Cloud backup

Cloud backup is optional and keeps local storage as the source of truth. BladeVault backs up to your own Google Drive, Dropbox, or both: connect them from **Settings → Backup & Restore** to upload or restore a complete archive, including images. With both connected, each backup goes to Google Drive first and then to Dropbox, one after the other.

## Connect Google Drive

In **Settings → Backup & Restore → Google Drive**, select **Connect Google Drive**, choose your Google account, and allow access. BladeVault can only see the files it creates in your Drive.

- **Back up** saves one file, `bladevault-data.tar.gz`, in a `BladeVault` folder in your Drive. Each backup replaces that file. This button backs up to Google Drive only.
- **Restore** downloads that file and replaces the local data on this device.
- To restore on another computer or server, connect the same Google account there.
- **Disconnect** removes Google Drive access from this device. The backup file stays in your Drive.

The backup file travels directly between your BladeVault server and Google Drive. The sign-in service at `auth.bladevault.pro` only completes the Google sign-in and never receives backup data. The Google Drive sign-in is stored in the private `._bladevault-control` folder in the data directory and is never included in a backup.

Google Drive backup is not available in the static web version.

## Connect Dropbox

In **Settings → Backup & Restore → Dropbox**, select **Connect Dropbox**, sign in to Dropbox, and allow access. The window closes by itself and Dropbox is connected; there is nothing to copy or set up. BladeVault gets its own app folder in your Dropbox and cannot see anything outside it.

- **Back up** saves one file, `bladevault-data.tar.gz`, in `Apps/<BladeVault app>/` in your Dropbox. Each backup replaces that file; Dropbox keeps earlier versions in the file's version history.
- **Back up**, **Restore** and **Disconnect** work as they do for Google Drive, for Dropbox only.

The backup travels directly between your BladeVault server and Dropbox. As with Google Drive, the sign-in service at `auth.bladevault.pro` only completes the Dropbox sign-in and refreshes access; it never receives backup data. The Dropbox sign-in is stored next to the Google Drive one in `._bladevault-control` and is never included in a backup.

## Automatic backup

Once a cloud is connected, **Settings → Backup & Restore → Automatic backup** backs up after edits settle. It goes to every connected cloud: Google Drive first, then Dropbox. The archive is made once and uploaded to each cloud in turn, never in parallel. If one cloud fails, the other still gets the backup; Settings shows the result for each cloud, and the failure stays in the Inbox until a backup reaches every connected cloud.

## How backups run

Manual and automatic backups run quietly on the local server. You can switch pages or reload the browser while an upload continues; check its status and the date of the backup in each cloud in **Settings → Backup & Restore**. Keep the desktop app or self-hosted server running until it finishes.

Automatic backups wait at least 30 seconds after edits settle and use a browser idle slot to start. During an open app session, changes made during a backup are grouped into a later backup. Each backup uploads the whole archive. Backup uploads and restore downloads have no application-imposed speed cap. Completion does not show a popup.

If Google or Dropbox stops accepting the sign-in, for example after you remove BladeVault's access from your account, BladeVault disconnects that cloud on this device. Automatic backup to it stops until you connect it again; another connected cloud keeps getting backups.

## How restores run

Restore also runs on the local server and continues when you switch pages or reload. You can browse the existing collection while BladeVault downloads and validates the backup; editing and automatic backups pause until the restore finishes.

BladeVault waits for active saves, briefly pauses access to install the restored vault, and refreshes open views and images afterward. Local MCP processes participate in the same access protection. Restoring a password-protected vault requires unlocking again with the backed-up password.

While the restored vault is being installed, the previous one is moved to a private `._bladevault-*` folder inside the data directory, so an interrupted restore can be rolled back. It is deleted as soon as the restore succeeds: BladeVault keeps no copy of the replaced vault. These folders are excluded from app backup archives. A restore replaces only the database and the `images` folder; other files you keep in the data directory stay where they are.

Earlier versions kept a copy after every restore. BladeVault deletes those copies when it starts, along with temporary files of interrupted backups and restores that are more than a day old. It leaves the copies alone while the current vault has no knives, because one of them may then be your only collection, and it never deletes other files of yours that ended up in a copy. Photos you put into the `images` folder yourself count as part of the vault, so keep your own files outside it.

## The BladeVault cloud account

Earlier versions could also back up to a BladeVault cloud account. That service has been retired, and its backups can no longer be restored. Use Google Drive, Dropbox or a local ZIP instead.

## Sign-in service override

Deployments can point Google Drive and Dropbox sign-in at their own service with `NEXT_PUBLIC_BLADEVAULT_AUTH_URL`. Leaving it unset uses `https://auth.bladevault.pro`. You can use the local vault and ZIP backups without connecting a cloud.

## Related

- [Back up and restore your vault](../guides/back-up-and-restore-your-vault.md) — connect Google Drive, create a backup, and restore it.
- [Your data](data.md) — data locations, local ZIP backups, and App lock.
