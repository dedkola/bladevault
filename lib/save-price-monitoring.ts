import { readJsonResponse } from '@/lib/api-response'
import {
  SETTINGS_UPDATED_EVENT,
  type AppSettings,
  type PriceMonitorScopeKind,
} from '@/lib/settings-shared'

/** Saves part of the price monitoring settings and shares the result. */
export async function savePriceMonitoring(
  patch: { enabled: boolean } | { scope: { kind: PriceMonitorScopeKind } },
  failure: string,
): Promise<void> {
  const response = await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ priceMonitoring: patch }),
  })
  const data = await readJsonResponse<{
    error?: string
    settings?: AppSettings
  }>(response)
  if (!response.ok || !data.settings) throw new Error(data.error || failure)
  window.dispatchEvent(
    new CustomEvent<Partial<AppSettings>>(SETTINGS_UPDATED_EVENT, {
      detail: data.settings,
    }),
  )
}
