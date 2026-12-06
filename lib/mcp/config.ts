import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { getLocalDataDirPath, getLocalDb } from '@/lib/local-db'
import { getMcpActivity } from '@/lib/mcp/activity'
import { publishMcpDiscovery } from '@/lib/mcp/discovery'
import { getSettings, saveSettings } from '@/lib/settings'
import { normalizeImageHostList } from '@/lib/settings-shared'
import { withVaultWriteSync } from '@/lib/vault-access'

type McpRuntimeSettingsUpdate = {
  enabled?: boolean
  writeEnabled?: boolean
  imageHostAllowlistEnabled?: boolean
  imageHostAllowlist?: string[]
}

const MCP_AUTH_TOKEN_SETTING_KEY = 'mcp_auth_token'

export type McpAuthToken = {
  token: string
  managedByEnvironment: boolean
}

function environmentFlag(value: string | undefined) {
  const normalized = value?.trim().toLowerCase()
  return {
    managed: Boolean(normalized),
    value: normalized === 'true' || normalized === '1',
  }
}

function getMcpControlState() {
  const settings = getSettings()
  const enabledOverride = environmentFlag(process.env.MCP_ENABLED)
  const writeOverride = environmentFlag(process.env.MCP_WRITE_ENABLED)

  return {
    enabled: enabledOverride.managed
      ? enabledOverride.value
      : settings.mcpEnabled,
    writeEnabled: writeOverride.managed
      ? writeOverride.value
      : settings.mcpWriteEnabled,
    enabledManagedByEnvironment: enabledOverride.managed,
    writeEnabledManagedByEnvironment: writeOverride.managed,
  }
}

export function areMcpWritesEnabled(): boolean {
  return getMcpControlState().writeEnabled
}

export type McpImageHostPolicy = {
  enabled: boolean
  hosts: string[]
  managedByEnvironment: boolean
}

/**
 * Which hosts MCP image tools may download from. Off by default (any public
 * https host). MCP_IMAGE_HOST_ALLOWLIST (comma separated) turns it on and
 * replaces the saved list, for Docker and other managed deployments.
 */
export function getMcpImageHostPolicy(): McpImageHostPolicy {
  const environment = process.env.MCP_IMAGE_HOST_ALLOWLIST?.trim()
  if (environment) {
    return {
      enabled: true,
      hosts: normalizeImageHostList(environment),
      managedByEnvironment: true,
    }
  }
  const settings = getSettings()
  return {
    enabled: settings.mcpImageHostAllowlistEnabled,
    hosts: settings.mcpImageHostAllowlist,
    managedByEnvironment: false,
  }
}

export function isMcpEnabled(): boolean {
  return getMcpControlState().enabled
}

function getPersistedMcpAuthToken(): string | null {
  const row = getLocalDb()
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(MCP_AUTH_TOKEN_SETTING_KEY) as { value: string } | undefined
  return row?.value.trim() || null
}

function createPersistedMcpAuthToken(): string {
  return withVaultWriteSync(() => {
    const token = `bv_mcp_${randomBytes(32).toString('base64url')}`
    getLocalDb()
      .prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
      .run(MCP_AUTH_TOKEN_SETTING_KEY, token)
    return getPersistedMcpAuthToken() || token
  })
}

export function getMcpAuthToken(): McpAuthToken {
  const environmentToken = process.env.MCP_AUTH_TOKEN?.trim()
  const auth = environmentToken
    ? { token: environmentToken, managedByEnvironment: true }
    : {
        token: getPersistedMcpAuthToken() || createPersistedMcpAuthToken(),
        managedByEnvironment: false,
      }
  // Keep the stdio bridge's copy current after restores or data-folder changes.
  publishMcpDiscovery(auth.token)
  return auth
}

export class McpSettingManagedError extends Error {}

export function updateMcpRuntimeSettings(updates: McpRuntimeSettingsUpdate) {
  const control = getMcpControlState()
  if (
    (updates.enabled !== undefined && control.enabledManagedByEnvironment) ||
    (updates.writeEnabled !== undefined &&
      control.writeEnabledManagedByEnvironment) ||
    ((updates.imageHostAllowlistEnabled !== undefined ||
      updates.imageHostAllowlist !== undefined) &&
      getMcpImageHostPolicy().managedByEnvironment)
  ) {
    throw new McpSettingManagedError(
      'This MCP setting is controlled by a deployment environment variable.',
    )
  }

  saveSettings({
    ...(updates.enabled === undefined ? {} : { mcpEnabled: updates.enabled }),
    ...(updates.writeEnabled === undefined
      ? {}
      : { mcpWriteEnabled: updates.writeEnabled }),
    ...(updates.enabled === false ? { mcpWriteEnabled: false } : {}),
    ...(updates.imageHostAllowlistEnabled === undefined
      ? {}
      : { mcpImageHostAllowlistEnabled: updates.imageHostAllowlistEnabled }),
    ...(updates.imageHostAllowlist === undefined
      ? {}
      : { mcpImageHostAllowlist: updates.imageHostAllowlist }),
  })

  return getMcpRuntimeStatus()
}

function getMcpDataStats() {
  const database = getLocalDb()
  const collection = database
    .prepare('SELECT COUNT(*) AS count FROM knives WHERE wishlist_only = 0')
    .get() as { count: number }
  const changes = database
    .prepare(
      `SELECT COUNT(DISTINCT operation_id) AS operation_count,
              COUNT(DISTINCT knife_id) AS knife_count,
              MAX(occurred_at) AS last_change_at
       FROM knife_change_log`,
    )
    .get() as {
    operation_count: number
    knife_count: number
    last_change_at: string | null
  }

  return {
    knifeCount: collection.count,
    writeOperationCount: changes.operation_count,
    changedKnifeCount: changes.knife_count,
    lastWriteAt: changes.last_change_at,
  }
}

export function getMcpRuntimeStatus() {
  const control = getMcpControlState()
  const auth = getMcpAuthToken()
  const packagedCommand = process.env.BLADEVAULT_MCP_NODE_COMMAND
  const packagedEntry = process.env.BLADEVAULT_MCP_ENTRY
  const standaloneEntry = path.join(process.cwd(), 'bladevault-mcp.mjs')
  const entry =
    packagedEntry ||
    (fs.existsSync(standaloneEntry)
      ? standaloneEntry
      : path.join(process.cwd(), 'dist/mcp/bladevault.mjs'))

  return {
    enabled: control.enabled,
    writeEnabled: control.writeEnabled,
    controls: {
      enabledManagedByEnvironment: control.enabledManagedByEnvironment,
      writeEnabledManagedByEnvironment:
        control.writeEnabledManagedByEnvironment,
    },
    http: {
      path: '/mcp',
      authConfigured: true,
      authToken: auth.token,
      authManagedByEnvironment: auth.managedByEnvironment,
      authRequiredForRemote: true,
    },
    tools: { read: 6, write: 2, total: 8 },
    imageHosts: getMcpImageHostPolicy(),
    activity: getMcpActivity(),
    stats: getMcpDataStats(),
    stdio: {
      command: packagedCommand || process.execPath,
      args: [entry, 'mcp'],
      env: {
        ELECTRON_RUN_AS_NODE: packagedCommand ? '1' : '',
        BLADEVAULT_DATA_DIR: getLocalDataDirPath(),
        MCP_WRITE_ENABLED: control.writeEnabled ? 'true' : 'false',
      },
    },
  }
}
