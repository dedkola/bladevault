import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CARD_FIELDS,
  DEFAULT_COLLECTION_DISPLAY,
  DEFAULT_PINNED_CARD_FIELDS,
  DEFAULT_PRICE_MONITORING,
  DEFAULT_SETTINGS,
  normalizePriceMonitoring,
  normalizeCollectionDisplay,
  normalizeCardFields,
  normalizeThemeStyle,
  applyThemeStyleToElement,
  applyThemeModeToElement,
  isDarkThemeActive,
  hasFixedColorMode,
  getModernThemeVariant,
  getNextThemeStyle,
  getThemePalette,
  getThemeFamily,
  isModernThemeFamily,
  readThemeStyleFromElement,
  normalizeDimensionUnit,
  normalizeCollectionCurrency,
  COLLECTION_CURRENCIES,
  normalizeKnifeDetailPanelWidth,
  KNIFE_DETAIL_PANEL_MAX,
  KNIFE_DETAIL_PANEL_MIN,
  QUICK_SWITCH_THEME_STYLES,
  THEME_STYLES,
} from '@/lib/settings-shared'

describe('normalizeCardFields', () => {
  it('keeps valid built-in and custom fields in their first-seen order', () => {
    expect(
      normalizeCardFields([
        'specs.price',
        'custom:acquired',
        'specs.price',
        'unknown',
        42,
      ]),
    ).toEqual(['specs.price', 'custom:acquired'])
  })

  it('uses an independent copy of the fallback for malformed input', () => {
    const normalized = normalizeCardFields(null)
    expect(normalized).toEqual(DEFAULT_CARD_FIELDS)
    expect(normalized).not.toBe(DEFAULT_CARD_FIELDS)
  })

  it('rejects an empty custom-field identifier', () => {
    expect(normalizeCardFields(['custom:', 'bladeStyle'])).toEqual([
      'bladeStyle',
    ])
  })

  it('falls back to the pinned defaults for pinned item fields', () => {
    expect(normalizeCardFields(null, DEFAULT_PINNED_CARD_FIELDS)).toEqual([
      'specs.bladeMaterial',
      'specs.bladeLength',
    ])
    expect(DEFAULT_SETTINGS.pinnedCardFields).toEqual(
      DEFAULT_PINNED_CARD_FIELDS,
    )
    expect(DEFAULT_SETTINGS.pinnedCardFields).not.toBe(
      DEFAULT_PINNED_CARD_FIELDS,
    )
  })
})

// Every style id that has shipped on main. Saved settings may still hold any
// of them, so never remove one; add new styles here when they ship.
const SHIPPED_THEME_STYLE_IDS = [
  'classic',
  'modern',
  'alloy',
  'forge',
  'titanium',
  'field',
  'lumen',
  'espresso',
  'phosphor',
  'atrium',
  'ledger',
  'bench',
  'amber',
]

describe('shipped style ids', () => {
  it('lists every current style', () => {
    expect(SHIPPED_THEME_STYLE_IDS).toEqual(
      expect.arrayContaining([...THEME_STYLES]),
    )
  })

  it.each(SHIPPED_THEME_STYLE_IDS)(
    'maps %s to a current style on purpose, not through the fallback',
    (id) => {
      const style = normalizeThemeStyle(id, 'classic')
      expect(THEME_STYLES).toContain(style)
      expect(normalizeThemeStyle(id, 'modern')).toBe(style)
    },
  )
})

describe('normalizeThemeStyle', () => {
  it('keeps supported theme styles and falls back to the default', () => {
    expect(normalizeThemeStyle('modern')).toBe('modern')
    expect(normalizeThemeStyle('classic')).toBe('classic')
    expect(normalizeThemeStyle('alloy')).toBe('alloy')
    expect(normalizeThemeStyle('forge')).toBe('forge')
    expect(normalizeThemeStyle('titanium')).toBe('titanium')
    expect(normalizeThemeStyle('field')).toBe('field')
    expect(normalizeThemeStyle('lumen')).toBe('lumen')
    expect(normalizeThemeStyle('phosphor')).toBe('phosphor')
    expect(normalizeThemeStyle('espresso')).toBe('espresso')
    expect(normalizeThemeStyle('amber')).toBe('espresso')
    // Shelf was removed; a saved choice falls back to the default.
    expect(normalizeThemeStyle('shelf')).toBe('classic')
    expect(normalizeThemeStyle('unknown')).toBe('classic')
    expect(normalizeThemeStyle(null)).toBe('classic')
  })

  it('preserves Alloy when an unrelated or invalid preference is normalized', () => {
    expect(normalizeThemeStyle(undefined, 'alloy')).toBe('alloy')
    expect(normalizeThemeStyle('unknown', 'alloy')).toBe('alloy')
  })
})

describe('theme families', () => {
  it('maps Forge, Titanium and Field onto the Modern layout', () => {
    expect(getThemeFamily('forge')).toBe('modern')
    expect(getThemeFamily('field')).toBe('modern')
    expect(getThemeFamily('alloy')).toBe('alloy')
    expect(getModernThemeVariant('titanium')).toBe('titanium')
    expect(getModernThemeVariant('modern')).toBeUndefined()
    expect(isModernThemeFamily('forge')).toBe(true)
    expect(isModernThemeFamily('classic')).toBe(false)
  })

  it('round-trips the style through root data attributes', () => {
    const element = { dataset: {} as DOMStringMap } as HTMLElement
    applyThemeStyleToElement(element, 'titanium')
    expect(element.dataset).toEqual({
      themeStyle: 'modern',
      themeVariant: 'titanium',
    })
    expect(readThemeStyleFromElement(element)).toBe('titanium')
    applyThemeStyleToElement(element, 'alloy')
    expect(element.dataset).toEqual({ themeStyle: 'alloy' })
    expect(readThemeStyleFromElement(element)).toBe('alloy')
  })

  it('cycles the quick switcher through every style', () => {
    expect(getNextThemeStyle('lumen')).toBe('espresso')
    expect(getNextThemeStyle('espresso')).toBe('phosphor')
    expect(getNextThemeStyle('phosphor')).toBe('atrium')
    expect(getNextThemeStyle('atrium')).toBe('ledger')
    expect(getNextThemeStyle('ledger')).toBe('bench')
    expect(getNextThemeStyle('bench')).toBe('classic')
    expect(getNextThemeStyle('classic')).toBe('alloy')
    expect(getNextThemeStyle('alloy')).toBe('modern')
    expect(getNextThemeStyle('modern')).toBe('forge')
    expect(getNextThemeStyle('forge')).toBe('titanium')
    expect(getNextThemeStyle('field')).toBe('lumen')
  })

  it('includes every style in the quick switcher', () => {
    expect([...QUICK_SWITCH_THEME_STYLES].sort()).toEqual(
      [...THEME_STYLES].sort(),
    )
  })
})

describe('light-only styles', () => {
  it('keeps Lumen light while remembering the saved dark mode', () => {
    const classes = new Set<string>()
    const element = {
      dataset: {} as DOMStringMap,
      classList: {
        toggle: (name: string, on: boolean) =>
          on ? classes.add(name) : classes.delete(name),
        contains: (name: string) => classes.has(name),
      },
    } as unknown as HTMLElement
    applyThemeStyleToElement(element, 'lumen')
    applyThemeModeToElement(element, 'dark')
    expect(element.dataset.themeMode).toBe('dark')
    expect(element.classList.contains('dark')).toBe(false)
    expect(isDarkThemeActive('dark', 'lumen')).toBe(false)

    applyThemeStyleToElement(element, 'forge')
    expect(element.classList.contains('dark')).toBe(true)
    applyThemeStyleToElement(element, 'lumen')
    expect(element.classList.contains('dark')).toBe(false)
    applyThemeStyleToElement(element, 'espresso')
    expect(element.classList.contains('dark')).toBe(false)
    expect(isDarkThemeActive('dark', 'espresso')).toBe(false)
    expect(isDarkThemeActive('dark', 'bench')).toBe(false)
  })
})

describe('Lumen palette', () => {
  it('marks Lumen-palette styles on the root and clears the mark for others', () => {
    const element = {
      dataset: {} as DOMStringMap,
      classList: { toggle: () => {}, contains: () => false },
    } as unknown as HTMLElement
    applyThemeStyleToElement(element, 'lumen')
    expect(element.dataset.themePalette).toBe('lumen')
    expect(getThemePalette('lumen')).toBe('lumen')
    expect(getThemePalette('bench')).toBe('lumen')
    applyThemeStyleToElement(element, 'forge')
    expect(element.dataset.themePalette).toBeUndefined()
    expect(getThemePalette('alloy')).toBeUndefined()
  })
})

describe('Ledger', () => {
  it('uses its own palette and follows the saved light or dark mode', () => {
    expect(getThemePalette('ledger')).toBeUndefined()
    expect(isDarkThemeActive('dark', 'ledger')).toBe(true)
    expect(isDarkThemeActive('light', 'ledger')).toBe(false)
  })
})

describe('dark-only styles', () => {
  it('keeps Phosphor dark while remembering the saved light mode', () => {
    const classes = new Set<string>()
    const element = {
      dataset: {} as DOMStringMap,
      classList: {
        toggle: (name: string, on: boolean) =>
          on ? classes.add(name) : classes.delete(name),
        contains: (name: string) => classes.has(name),
      },
    } as unknown as HTMLElement
    applyThemeStyleToElement(element, 'phosphor')
    applyThemeModeToElement(element, 'light')
    expect(element.dataset.themeStyle).toBe('modern')
    expect(element.dataset.themeVariant).toBe('phosphor')
    expect(element.dataset.themeMode).toBe('light')
    expect(element.classList.contains('dark')).toBe(true)
    expect(isDarkThemeActive('light', 'phosphor')).toBe(true)
    expect(hasFixedColorMode('phosphor')).toBe(true)
    expect(hasFixedColorMode('forge')).toBe(false)

    applyThemeStyleToElement(element, 'forge')
    expect(element.classList.contains('dark')).toBe(false)
    applyThemeStyleToElement(element, 'lumen')
    expect(element.classList.contains('dark')).toBe(false)
    applyThemeStyleToElement(element, 'phosphor')
    expect(element.classList.contains('dark')).toBe(true)
  })
})

describe('normalizeCollectionDisplay', () => {
  it('rejects unknown columns and invalid layout values while preserving valid choices', () => {
    expect(
      normalizeCollectionDisplay({
        columns: ['status', 'unknown', 'status'],
        view: 'other',
        sort: 'model',
        density: false,
      }),
    ).toEqual({
      ...DEFAULT_COLLECTION_DISPLAY,
      columns: ['status'],
      sort: 'model',
    })
  })

  it('keeps additional fields and custom-field identifiers while removing duplicates and invalid fields', () => {
    expect(
      normalizeCollectionDisplay({
        columns: [
          'modelNumber',
          'custom:inventory',
          'description',
          'custom:',
          'unknown',
          'custom:inventory',
        ],
      }).columns,
    ).toEqual(['modelNumber', 'custom:inventory', 'description'])
  })

  it('validates saved column widths and bounds invalid sizes', () => {
    expect(
      normalizeCollectionDisplay({
        columnWidths: {
          knife: 20,
          steel: 120.4,
          maker: 9999,
          unknown: 100,
          status: Infinity,
          'custom:inventory': 180,
        },
      }).columnWidths,
    ).toEqual({ knife: 140, steel: 120, maker: 800, 'custom:inventory': 180 })
  })

  it('validates the table header sort and lets it be cleared', () => {
    expect(
      normalizeCollectionDisplay({
        columnSort: { key: 'blade', direction: 'desc' },
      }).columnSort,
    ).toEqual({ key: 'blade', direction: 'desc' })
    expect(
      normalizeCollectionDisplay({
        columnSort: { key: 'unknown', direction: 'asc' },
      }).columnSort,
    ).toBeNull()
    expect(
      normalizeCollectionDisplay({
        columnSort: { key: 'knife', direction: 'sideways' },
      }).columnSort,
    ).toBeNull()
    const current = {
      ...DEFAULT_COLLECTION_DISPLAY,
      columnSort: { key: 'maker', direction: 'asc' as const },
    }
    expect(
      normalizeCollectionDisplay({ sort: 'brand' }, current).columnSort,
    ).toEqual(current.columnSort)
    expect(
      normalizeCollectionDisplay({ columnSort: null }, current).columnSort,
    ).toBeNull()
  })

  it('allows every optional column to be hidden and defaults missing preferences', () => {
    expect(normalizeCollectionDisplay({ columns: [] }).columns).toEqual([])
    expect(normalizeCollectionDisplay(null)).toEqual(DEFAULT_COLLECTION_DISPLAY)
  })
})

describe('normalizeDimensionUnit', () => {
  it('keeps supported choices and defaults missing or malformed values to inches', () => {
    for (const unit of ['in', 'mm', 'both'] as const) {
      expect(normalizeDimensionUnit(unit)).toBe(unit)
    }
    expect(normalizeDimensionUnit(undefined)).toBe('in')
    expect(normalizeDimensionUnit('cm')).toBe('in')
    expect(normalizeDimensionUnit({})).toBe('in')
  })

  it('preserves the saved preference for an invalid or unrelated update', () => {
    expect(normalizeDimensionUnit(undefined, 'both')).toBe('both')
    expect(normalizeDimensionUnit('cm', 'mm')).toBe('mm')
  })
})

describe('normalizeCollectionCurrency', () => {
  it('keeps supported currencies and defaults anything else to USD', () => {
    for (const currency of COLLECTION_CURRENCIES) {
      expect(normalizeCollectionCurrency(currency)).toBe(currency)
    }
    expect(normalizeCollectionCurrency(undefined)).toBe('USD')
    expect(normalizeCollectionCurrency('aud')).toBe('USD')
    expect(normalizeCollectionCurrency('XYZ')).toBe('USD')
    expect(normalizeCollectionCurrency(42)).toBe('USD')
  })

  it('preserves the saved currency for an invalid or unrelated update', () => {
    expect(normalizeCollectionCurrency(undefined, 'AUD')).toBe('AUD')
    expect(normalizeCollectionCurrency('XYZ', 'JPY')).toBe('JPY')
  })

  it('lists only currencies with a built-in USD rate', async () => {
    const { USD_RATES } = await import('@/lib/collection-value')
    for (const currency of COLLECTION_CURRENCIES) {
      expect(USD_RATES[currency]).toBeGreaterThan(0)
    }
  })
})

describe('normalizeKnifeDetailPanelWidth', () => {
  it('rounds and clamps pixel widths', () => {
    expect(normalizeKnifeDetailPanelWidth(455.4)).toBe(455)
    expect(normalizeKnifeDetailPanelWidth('600')).toBe(600)
    expect(normalizeKnifeDetailPanelWidth(10)).toBe(KNIFE_DETAIL_PANEL_MIN)
    expect(normalizeKnifeDetailPanelWidth(5000)).toBe(KNIFE_DETAIL_PANEL_MAX)
  })

  it('treats null as a reset and keeps the fallback for anything else', () => {
    expect(normalizeKnifeDetailPanelWidth(null, 500)).toBeNull()
    expect(normalizeKnifeDetailPanelWidth(undefined, 500)).toBe(500)
    expect(normalizeKnifeDetailPanelWidth('wide', 500)).toBe(500)
    expect(normalizeKnifeDetailPanelWidth(Number.NaN)).toBeNull()
  })
})

describe('normalizePriceMonitoring partial patches', () => {
  // The footer quick menu saves only `enabled` or `scope.kind`; the rest of
  // the monitoring settings must come from what is saved, not the defaults.
  const current = normalizePriceMonitoring(
    {
      enabled: true,
      scope: { kind: 'selected', knifeIds: ['knife-a', 'knife-b'] },
      schedule: { intervalHours: 6, slowOutOfStock: false },
      pacing: { minGapSeconds: 45 },
      notify: Object.fromEntries(
        Object.keys(DEFAULT_PRICE_MONITORING.notify).map((key) => [key, false]),
      ),
      ai: {
        ...DEFAULT_PRICE_MONITORING.ai,
        enabled: true,
        model: 'test-model',
      },
      otherStores: { ...DEFAULT_PRICE_MONITORING.otherStores, enabled: true },
    },
    DEFAULT_PRICE_MONITORING,
  )

  it('pauses without touching anything else', () => {
    const next = normalizePriceMonitoring({ enabled: false }, current)
    expect(next).toEqual({ ...current, enabled: false })
  })

  it('changes the scope kind and keeps the selected knives', () => {
    const next = normalizePriceMonitoring(
      { scope: { kind: 'everything' } },
      current,
    )
    expect(next).toEqual({
      ...current,
      scope: { kind: 'everything', knifeIds: ['knife-a', 'knife-b'] },
    })
  })

  it('starts from saved values that differ from the defaults', () => {
    expect(current.schedule.intervalHours).toBe(6)
    expect(current.pacing.minGapSeconds).toBe(45)
    expect(current.ai.model).toBe('test-model')
    expect(current.otherStores.enabled).toBe(true)
  })
})
