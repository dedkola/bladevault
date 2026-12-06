// With "App folder" access the path is inside Apps/<app name>/ in Dropbox,
// and BladeVault cannot see anything outside that folder.
export const DROPBOX_BACKUP_PATH = '/bladevault-data.tar.gz'

// Sent by the BladeVault sign-in service's Dropbox popup to the app window.
export const DROPBOX_AUTH_CODE_MESSAGE = 'bladevault-dropbox-auth-code'
export const DROPBOX_AUTH_ERROR_MESSAGE = 'bladevault-dropbox-auth-error'
