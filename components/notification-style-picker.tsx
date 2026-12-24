'use client'

import { cn } from '@/lib/utils'

/** Where Settings → Notifications links to change how messages arrive. */
export const NOTIFICATION_STYLE_ID = 'notification-style'

const STYLE_OPTIONS = [
  {
    value: 'inbox',
    popups: false,
    name: 'Inbox only',
    note: 'Nothing appears over the page. New messages wait in the Inbox.',
  },
  {
    value: 'popup',
    popups: true,
    name: 'Inbox + pop-up',
    note: 'New messages also slide in at the top right until you close them.',
  },
] as const

/**
 * Settings → Appearance: two pictures of the app window that show how new
 * messages arrive. Picks the pop-up master switch; the kinds of pop-up are in
 * Settings → Notifications.
 */
export function NotificationStylePicker({
  popupsEnabled,
  disabled,
  onChange,
}: {
  popupsEnabled: boolean
  disabled?: boolean
  onChange: (popupsEnabled: boolean) => void
}) {
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      disabled ||
      !['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)
    )
      return
    event.preventDefault()
    // Two options: every arrow key moves to the other one.
    onChange(!popupsEnabled)
    event.currentTarget
      .querySelector<HTMLButtonElement>('[aria-checked="false"]')
      ?.focus()
  }

  return (
    <div
      id={NOTIFICATION_STYLE_ID}
      role="radiogroup"
      aria-label="New messages"
      aria-disabled={disabled || undefined}
      className="notification-style-options"
      onKeyDown={handleKeyDown}
    >
      {STYLE_OPTIONS.map((option) => {
        const isActive = option.popups === popupsEnabled
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            tabIndex={isActive ? 0 : -1}
            disabled={disabled}
            onClick={() => {
              if (!isActive) onChange(option.popups)
            }}
            className={cn('theme-style-option', isActive && 'is-active')}
          >
            <span
              aria-hidden="true"
              className="theme-style-swatch notification-style-swatch"
            >
              <span className="theme-style-swatch-rail">
                <span className="notification-style-nav" />
                <span className="notification-style-nav" />
                <span className="notification-style-nav is-inbox">
                  <span className="notification-style-badge" />
                </span>
              </span>
              <span className="theme-style-swatch-body">
                <span className="theme-style-swatch-title" />
                <span className="theme-style-swatch-line" />
                <span className="theme-style-swatch-line is-short" />
                <span className="theme-style-swatch-card" />
              </span>
              {option.popups ? (
                <span className="notification-style-popup">
                  <span className="notification-style-popup-dot" />
                  <span className="notification-style-popup-text">
                    <span />
                    <span />
                  </span>
                </span>
              ) : null}
            </span>
            <span className="theme-style-meta">
              <span className="theme-style-name">{option.name}</span>
              <span className="theme-style-note">{option.note}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
