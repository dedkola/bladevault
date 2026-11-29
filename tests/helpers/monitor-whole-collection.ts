import { getLocalDb } from '@/lib/local-db'
import { getSettings, saveSettings } from '@/lib/settings'

/**
 * Price monitoring covers the Wishlist. Tests about checks, queues and
 * insights (not about What to monitor) call this so every knife, also one
 * added later, is on it.
 */
export function monitorWholeCollection() {
  const insert = (id: string, from: string) =>
    `INSERT INTO wishlist_items (knife_id, lane, position, added_at, updated_at)
     SELECT ${id}, 'next', 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'
     ${from} WHERE NOT EXISTS (
       SELECT 1 FROM wishlist_items w WHERE w.knife_id = ${id})`
  getLocalDb().exec(`
    DROP TRIGGER IF EXISTS test_monitor_all;
    CREATE TEMP TRIGGER test_monitor_all AFTER INSERT ON main.knives BEGIN
      ${insert('NEW.id', '')};
    END;
    ${insert('k.id', 'FROM knives k')};
  `)
}

/** Everything, with only these knives on the Wishlist. */
export function monitorWishlistFirst(
  knifeIds: string[],
  superSalePercent = 50,
) {
  const db = getLocalDb()
  db.exec('DROP TRIGGER IF EXISTS test_monitor_all; DELETE FROM wishlist_items')
  const at = '2026-01-01T00:00:00.000Z'
  knifeIds.forEach((id, index) =>
    db
      .prepare("INSERT INTO wishlist_items VALUES (?, 'next', ?, ?, ?)")
      .run(id, index, at, at),
  )
  saveSettings({
    priceMonitoring: {
      ...getSettings().priceMonitoring,
      scope: { kind: 'everything', knifeIds: [] },
      collectionPass: { superSalePercent },
    },
  })
}
