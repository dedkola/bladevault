'use client'

import { getApiErrorMessage, readJsonResponse } from '@/lib/api-response'

type SignInPopupOptions = {
  // The app route that begins and completes sign-in for this cloud.
  connectPath: string
  popupName: string
  // Names the sign-in in messages, such as "Google" or "Dropbox".
  signInLabel: string
  codeMessageType: string
  errorMessageType: string
}

type PopupMessage =
  | { type: string; code?: unknown; state?: unknown }
  | { type: string; error?: { message?: string } }

function waitForCode(
  popup: Window,
  authOrigin: string,
  state: string,
  options: SignInPopupOptions,
): Promise<string> {
  const label = options.signInLabel
  return new Promise((resolve, reject) => {
    let settled = false
    const cleanup = () => {
      if (settled) return
      settled = true
      window.removeEventListener('message', onMessage)
      window.clearInterval(closedPoll)
      window.clearTimeout(timeout)
    }
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== authOrigin) return
      const data = event.data as PopupMessage
      if (!data || typeof data !== 'object' || !('type' in data)) return
      if (data.type === options.errorMessageType) {
        cleanup()
        const message =
          'error' in data && typeof data.error?.message === 'string'
            ? data.error.message
            : ''
        reject(new Error(message || `${label} sign-in failed.`))
        return
      }
      if (data.type !== options.codeMessageType) return
      if (!('code' in data) || data.state !== state) return
      if (typeof data.code !== 'string') return
      cleanup()
      resolve(data.code)
    }
    const closedPoll = window.setInterval(() => {
      if (popup.closed) {
        cleanup()
        reject(new Error(`${label} sign-in was closed before completion.`))
      }
    }, 500)
    const timeout = window.setTimeout(
      () => {
        cleanup()
        try {
          popup.close()
        } catch {
          // ignore
        }
        reject(new Error(`${label} sign-in timed out. Please try again.`))
      },
      5 * 60 * 1000,
    )
    window.addEventListener('message', onMessage)
  })
}

/**
 * Runs a cloud sign-in through the BladeVault sign-in service: the server
 * starts it and keeps the PKCE verifier, a popup collects the user's approval,
 * and the returned code goes back to the server. Access never reaches the
 * browser. Resolves with the server's response to the completed sign-in.
 */
export async function runCloudSignInPopup(
  options: SignInPopupOptions,
): Promise<Response> {
  let popup: Window | null = null
  try {
    const beginResponse = await fetch(options.connectPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'begin',
        clientOrigin: window.location.origin,
      }),
    })
    const begin = await readJsonResponse<{
      startUrl?: string
      state?: string
      authOrigin?: string
      error?: string
    }>(beginResponse)
    if (
      !beginResponse.ok ||
      !begin.startUrl ||
      !begin.state ||
      !begin.authOrigin
    ) {
      throw new Error(
        getApiErrorMessage(
          begin,
          `Could not start ${options.signInLabel} sign-in.`,
        ),
      )
    }

    popup = window.open(
      begin.startUrl,
      options.popupName,
      'width=500,height=640,menubar=no,toolbar=no',
    )
    if (!popup) {
      throw new Error('Popup was blocked. Allow popups and try again.')
    }
    const code = await waitForCode(
      popup,
      begin.authOrigin,
      begin.state,
      options,
    )
    // The callback page closes itself; make sure even if finishing fails.
    try {
      popup.close()
    } catch {
      // ignore
    }

    return await fetch(options.connectPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'complete', state: begin.state, code }),
    })
  } catch (error) {
    try {
      popup?.close()
    } catch {
      // ignore
    }
    throw error
  }
}
