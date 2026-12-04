import { inspect } from 'node:util'
import { redactSecrets } from '@/lib/price-monitor/secret-registry'

// API routes turn unexpected failures into JSON 500 responses, so Next never
// logs them. Call this in those catch blocks so they show up in server logs
// (Docker logs, the desktop app's server.log). Aborted requests are expected
// and stay quiet. The price AI key is redacted wherever it appears.
export function reportServerError(error: unknown, route: string) {
  if (error instanceof Error && error.name === 'AbortError') return
  console.error(
    redactSecrets(
      `[bladevault-server] ${route} failed: ${inspect(error, { depth: 4 })}`,
    ),
  )
}
