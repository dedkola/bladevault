'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  SettingsRow,
  SettingsSection,
  SettingsSwitch,
} from '@/components/settings-panels'
import { NOTIFICATION_STYLE_ID } from '@/components/notification-style-picker'
import { NumberField } from '@/components/price-drops/price-monitoring-settings'
import { DesktopNotificationSettings } from '@/components/price-drops/desktop-notification-settings'
import { DaysInput } from '@/components/maintenance-settings'
import { hasServerRuntime } from '@/lib/runtime-capabilities'
import {
  isSuperSaleRuleOn,
  PRICE_MONITORING_LIMITS,
  type AchievementSettings,
  type BackupNotificationSettings,
  type MaintenanceReminderSettings,
  type PopupNotificationSettings,
  type PriceMonitoringSettings,
  type PriceNotifyCategories,
} from '@/lib/settings-shared'

const NOTIFY_OPTIONS: ReadonlyArray<{
  key: keyof PriceNotifyCategories
  label: string
  description: string
}> = [
  {
    key: 'drop',
    label: 'Price drops',
    description: 'A store lowered the price.',
  },
  {
    key: 'increase',
    label: 'Price increases',
    description: 'A store raised the price.',
  },
  {
    key: 'outOfStock',
    label: 'Out of stock',
    description: 'No store you monitor has the knife in stock any more.',
  },
  {
    key: 'backInStock',
    label: 'Back in stock',
    description: 'A store has the knife again after every store was out.',
  },
]

const POPUP_KIND_OPTIONS: ReadonlyArray<{
  key: Exclude<keyof PopupNotificationSettings, 'enabled'>
  label: string
  description: string
}> = [
  {
    key: 'price',
    label: 'Prices and stock',
    description: 'Price drops, increases and stock changes.',
  },
  {
    key: 'care',
    label: 'Care reminders',
    description: 'A knife is due for care soon or overdue.',
  },
  {
    key: 'system',
    label: 'System messages',
    description:
      'Failed backups, notes from the AI price supervisor and the daily carry question.',
  },
]

function SettingsLink({ tab, children }: { tab: string; children: string }) {
  return (
    <Link
      href={`/settings?tab=${tab}`}
      className="underline underline-offset-2 hover:text-foreground"
    >
      {children}
    </Link>
  )
}

function PopupStyleLink() {
  return (
    <SettingsLink tab={`appearance#${NOTIFICATION_STYLE_ID}`}>
      Appearance → Notifications
    </SettingsLink>
  )
}

/**
 * Settings → Notifications: every alert, reminder and system notification in
 * one place. Each section edits its feature's own settings slice and saves
 * through the same handler as that feature's tab.
 */
export function NotificationSettings({
  priceMonitoring,
  priceDisabled,
  onPriceMonitoringChange,
  reminders,
  remindersDisabled,
  onRemindersChange,
  achievements,
  achievementsDisabled,
  onAchievementsChange,
  backupNotifications,
  backupNotificationsDisabled,
  onBackupNotificationsChange,
  popupNotifications,
  popupNotificationsDisabled,
  onPopupNotificationsChange,
  carryQuestion,
  carryQuestionDisabled,
  onCarryQuestionChange,
}: {
  priceMonitoring: PriceMonitoringSettings
  priceDisabled?: boolean
  onPriceMonitoringChange: (next: PriceMonitoringSettings) => void
  reminders: MaintenanceReminderSettings
  remindersDisabled?: boolean
  onRemindersChange: (next: MaintenanceReminderSettings) => void
  achievements: AchievementSettings
  achievementsDisabled?: boolean
  onAchievementsChange: (next: AchievementSettings) => void
  backupNotifications: BackupNotificationSettings
  backupNotificationsDisabled?: boolean
  onBackupNotificationsChange: (next: BackupNotificationSettings) => void
  popupNotifications: PopupNotificationSettings
  popupNotificationsDisabled?: boolean
  onPopupNotificationsChange: (next: PopupNotificationSettings) => void
  carryQuestion: boolean
  carryQuestionDisabled?: boolean
  onCarryQuestionChange: (next: boolean) => void
}) {
  // The static web app has no server: no AI digest or Inbox system messages.
  const [serverRuntime] = useState(hasServerRuntime)

  const updatePrice = (patch: Partial<PriceMonitoringSettings>) =>
    onPriceMonitoringChange({ ...priceMonitoring, ...patch })
  const updateNotify = (patch: Partial<PriceNotifyCategories>) =>
    updatePrice({ notify: { ...priceMonitoring.notify, ...patch } })
  const updateThresholds = (
    patch: Partial<PriceMonitoringSettings['thresholds']>,
  ) => updatePrice({ thresholds: { ...priceMonitoring.thresholds, ...patch } })
  const superSaleRuleOn = isSuperSaleRuleOn(priceMonitoring)
  const ai = priceMonitoring.ai
  const aiOff = !ai.enabled

  const updateReminders = (patch: Partial<MaintenanceReminderSettings>) =>
    onRemindersChange({ ...reminders, ...patch })
  const remindersOff = remindersDisabled || !reminders.enabled

  const updateAchievements = (patch: Partial<AchievementSettings>) =>
    onAchievementsChange({ ...achievements, ...patch })
  const achievementsOff = achievementsDisabled || !achievements.enabled

  const updateBackupNotifications = (
    patch: Partial<BackupNotificationSettings>,
  ) => onBackupNotificationsChange({ ...backupNotifications, ...patch })

  const updatePopups = (patch: Partial<PopupNotificationSettings>) =>
    onPopupNotificationsChange({ ...popupNotifications, ...patch })
  const popupsOff = popupNotificationsDisabled || !popupNotifications.enabled

  return (
    <div className="settings-grid">
      <SettingsSection
        title="In-app pop-ups"
        description={
          popupNotifications.enabled ? (
            <>
              New Inbox messages slide in at the top right of the window and
              stay until you close them. Clicking one opens it and marks it
              read. To keep messages in the Inbox only, change it in{' '}
              <PopupStyleLink />.
            </>
          ) : (
            <>
              Pop-ups are off: new messages stay in the Inbox only. Turn them on
              in <PopupStyleLink />.
            </>
          )
        }
      >
        {POPUP_KIND_OPTIONS.map((option) => (
          <SettingsRow
            key={option.key}
            inline
            label={option.label}
            description={option.description}
          >
            <SettingsSwitch
              aria-label={`Pop-ups for ${option.label.toLowerCase()}`}
              checked={popupNotifications[option.key]}
              disabled={popupsOff}
              onCheckedChange={(checked) =>
                updatePopups({ [option.key]: checked })
              }
            />
          </SettingsRow>
        ))}
      </SettingsSection>

      <SettingsSection
        title="Price drops & stock"
        description="Changes found by a price check show up in the Inbox under Prices. Repeats for the same store update one notification instead of adding more."
      >
        {NOTIFY_OPTIONS.map((option) => (
          <SettingsRow
            key={option.key}
            inline
            label={option.label}
            description={option.description}
          >
            <SettingsSwitch
              aria-label={`Notify about ${option.label.toLowerCase()}`}
              checked={priceMonitoring.notify[option.key]}
              disabled={priceDisabled}
              onCheckedChange={(checked) =>
                updateNotify({ [option.key]: checked })
              }
            />
          </SettingsRow>
        ))}
        <SettingsRow
          label="Minimum change"
          description="For Wishlist knives. Price changes smaller than this don't notify and show as No change on Price Drops, with the small move as a hint. Set it to 0 to count every price change. Stock changes always notify."
        >
          <NumberField
            aria-label="Minimum price change in percent"
            value={priceMonitoring.thresholds.minPercent}
            min={PRICE_MONITORING_LIMITS.minPercent[0]}
            max={PRICE_MONITORING_LIMITS.minPercent[1]}
            decimals={1}
            unit="%"
            disabled={priceDisabled}
            onCommit={(minPercent) => updateThresholds({ minPercent })}
          />
        </SettingsRow>
        {serverRuntime ? (
          <SettingsRow
            inline
            label="Daily summary in the Inbox"
            description={
              aiOff ? (
                <>
                  Once a day, AI writes a short price summary. Turn on AI in{' '}
                  <SettingsLink tab="prices">
                    Price monitoring → AI assistance
                  </SettingsLink>{' '}
                  first.
                </>
              ) : (
                "Once a day, AI writes a short summary: the best current prices against regular prices, drops and restocks of the last 24 hours, store pages that broke, and what AI fixed. Each day's summary replaces the last. Only knife names, store names and prices are sent: no notes, photos or links."
              )
            }
          >
            <SettingsSwitch
              aria-label="Let AI write a daily price summary in the Inbox"
              checked={ai.dailyDigest}
              disabled={priceDisabled || aiOff}
              onCheckedChange={(dailyDigest) =>
                updatePrice({ ai: { ...ai, dailyDigest } })
              }
            />
          </SettingsRow>
        ) : null}
      </SettingsSection>

      <SettingsSection
        title="Knives off the Wishlist"
        description="The rest of the collection (Everything) or the knives you chose (Wishlist + selected). They follow their own rule instead of the settings above."
      >
        <SettingsRow
          label="Notify only about a super sale"
          description={
            superSaleRuleOn ? (
              "These knives send an Inbox message only when a price falls at least this far below the knife's regular price, or reaches its own target price. Smaller drops, increases and stock changes stay on Price Drops."
            ) : (
              <>
                Applies while knives off the Wishlist are checked. Set What to
                monitor to{' '}
                <SettingsLink tab="prices">
                  Everything or Wishlist + selected
                </SettingsLink>{' '}
                in Price monitoring first.
              </>
            )
          }
        >
          <NumberField
            aria-label="Super sale: percent below regular price"
            value={priceMonitoring.collectionPass.superSalePercent}
            min={PRICE_MONITORING_LIMITS.superSalePercent[0]}
            max={PRICE_MONITORING_LIMITS.superSalePercent[1]}
            unit="% below regular"
            disabled={priceDisabled || !superSaleRuleOn}
            onCommit={(superSalePercent) =>
              updatePrice({
                collectionPass: {
                  ...priceMonitoring.collectionPass,
                  superSalePercent,
                },
              })
            }
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title="Maintenance reminders"
        description={
          <>
            Reminders are worked out from your maintenance log. Set how often
            each kind of care is due in{' '}
            <SettingsLink tab="maintenance">Maintenance</SettingsLink>.
          </>
        }
      >
        <SettingsRow
          inline
          label="Show care reminders"
          description="Due badges on cards, the Care filter in the collection, care notes in the Inbox, and the Care status card on Insights."
        >
          <SettingsSwitch
            aria-label="Show care reminders"
            checked={reminders.enabled}
            disabled={remindersDisabled}
            onCheckedChange={(enabled) => updateReminders({ enabled })}
          />
        </SettingsRow>
        <SettingsRow
          label="“Due soon” window"
          description="How many days before the deadline a knife is flagged as due soon."
        >
          <DaysInput
            aria-label="Due soon window in days"
            value={reminders.dueSoonDays}
            min={0}
            max={365}
            disabled={remindersOff}
            onCommit={(dueSoonDays) => updateReminders({ dueSoonDays })}
          />
        </SettingsRow>
      </SettingsSection>

      {serverRuntime ? (
        <SettingsSection title="Carry log">
          <SettingsRow
            inline
            label="Ask what I’m carrying"
            description="Once a day, when you first open BladeVault or come back to it, the Inbox asks which knife you carry and offers the ones from the last 30 days. No question comes on a day you already logged."
          >
            <SettingsSwitch
              aria-label="Ask every day which knife I carry"
              checked={carryQuestion}
              disabled={carryQuestionDisabled}
              onCheckedChange={onCarryQuestionChange}
            />
          </SettingsRow>
        </SettingsSection>
      ) : null}

      <SettingsSection title="System notifications">
        <DesktopNotificationSettings />
        <SettingsRow
          inline
          label="Celebrate achievements on screen"
          description={
            !achievements.enabled ? (
              <>
                Achievements are off. Turn them on in{' '}
                <SettingsLink tab="achievements">Achievements</SettingsLink>.
              </>
            ) : popupNotifications.enabled ? (
              'Show a message when you unlock one, with confetti for Gold and Platinum.'
            ) : (
              <>
                Pop-ups are off. Turn them on in <PopupStyleLink />.
              </>
            )
          }
        >
          <SettingsSwitch
            aria-label="Celebrate achievements on screen"
            checked={achievements.celebrate}
            disabled={achievementsOff || !popupNotifications.enabled}
            onCheckedChange={(celebrate) => updateAchievements({ celebrate })}
          />
        </SettingsRow>
        {serverRuntime ? (
          <SettingsRow
            inline
            label="Achievement Inbox messages"
            description="Keep a note of each unlock in the Inbox."
          >
            <SettingsSwitch
              aria-label="Achievement Inbox messages"
              checked={achievements.inbox}
              disabled={achievementsOff}
              onCheckedChange={(inbox) => updateAchievements({ inbox })}
            />
          </SettingsRow>
        ) : null}
        {serverRuntime ? (
          <>
            <SettingsRow
              inline
              label="Cloud backup finished"
              description={
                <>
                  Add an Inbox message each time a backup to Google Drive or
                  Dropbox finishes, including automatic ones. A newer backup
                  replaces the last message. Failed backups always show. Set up
                  cloud backup in{' '}
                  <SettingsLink tab="backup">Backup</SettingsLink>.
                </>
              }
            >
              <SettingsSwitch
                aria-label="Inbox message when a cloud backup finishes"
                checked={backupNotifications.backup}
                disabled={backupNotificationsDisabled}
                onCheckedChange={(backup) =>
                  updateBackupNotifications({ backup })
                }
              />
            </SettingsRow>
            <SettingsRow
              inline
              label="Restored from the cloud"
              description="Add an Inbox message after your vault is restored from a Google Drive or Dropbox backup, so you can see when it happened."
            >
              <SettingsSwitch
                aria-label="Inbox message after a restore from the cloud"
                checked={backupNotifications.restore}
                disabled={backupNotificationsDisabled}
                onCheckedChange={(restore) =>
                  updateBackupNotifications({ restore })
                }
              />
            </SettingsRow>
          </>
        ) : null}
      </SettingsSection>
    </div>
  )
}
