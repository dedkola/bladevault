import { withVaultMutationRequest } from '@/lib/vault-mutation-request'
import { requireAppUnlock } from '@/lib/app-lock'
import { z } from 'zod/v4'
import {
  getMcpRuntimeStatus,
  McpSettingManagedError,
  updateMcpRuntimeSettings,
} from '@/lib/mcp/config'
import { reportServerError } from '@/lib/server-error-log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const updateSchema = z
  .object({
    enabled: z.boolean().optional(),
    writeEnabled: z.boolean().optional(),
    imageHostAllowlistEnabled: z.boolean().optional(),
    imageHostAllowlist: z.array(z.string().max(2048)).max(500).optional(),
  })
  .strict()
  .refine(
    (value) => Object.values(value).some((entry) => entry !== undefined),
    { message: 'Provide an MCP setting to update.' },
  )

export async function GET(request: Request) {
  const locked = requireAppUnlock(request)
  if (locked) return locked

  try {
    return Response.json(
      { mcp: getMcpRuntimeStatus() },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    reportServerError(error, '/api/settings/mcp')
    const message =
      error instanceof Error ? error.message : 'Failed to load MCP settings.'
    return Response.json({ error: message }, { status: 500 })
  }
}

export async function POST(request: Request) {
  return withVaultMutationRequest(request, async () => {
    const locked = requireAppUnlock(request)
    if (locked) return locked

    const parsed = updateSchema.safeParse(
      await request.json().catch(() => null),
    )
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message || 'Invalid MCP settings.' },
        { status: 400 },
      )
    }

    try {
      return Response.json(
        { mcp: updateMcpRuntimeSettings(parsed.data) },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to save MCP settings.'
      if (!(error instanceof McpSettingManagedError)) {
        reportServerError(error, '/api/settings/mcp')
      }
      return Response.json(
        { error: message },
        { status: error instanceof McpSettingManagedError ? 409 : 500 },
      )
    }
  })
}
