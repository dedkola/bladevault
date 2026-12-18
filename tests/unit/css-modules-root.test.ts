import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'

// CLAUDE.md / .claude/rules/ui.md: in CSS Modules, an attribute-only selector
// must hang off the component's root class, e.g.
// `.root[data-theme-variant='forge'] .cell`, not `[data-theme-variant='forge'] .cell`.

const ROOT = path.resolve(__dirname, '../..')
const FOLDERS = ['app', 'components', 'static-app']

function moduleCssFiles(): string[] {
  return FOLDERS.flatMap((folder) =>
    readdirSync(path.join(ROOT, folder), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.module.css') && !file.includes('.next'))
      .map((file) => path.join(folder, file)),
  )
}

// A rule nested in another rule compiles under its parent's selector, so only
// top-level rules (possibly inside @media and similar) are checked.
function isTopLevel(rule: postcss.Rule): boolean {
  for (
    let parent: postcss.Node | undefined = rule.parent;
    parent;
    parent = parent.parent
  ) {
    if (parent.type === 'rule') return false
    if (
      parent.type === 'atrule' &&
      /keyframes$/i.test((parent as postcss.AtRule).name)
    )
      return false
  }
  return true
}

// Top-level selectors in `file` whose first part is an attribute selector.
function attributeOnlySelectors(file: string, css: string): string[] {
  const found: string[] = []
  postcss.parse(css, { from: file }).walkRules((rule) => {
    if (!isTopLevel(rule)) return
    for (const selector of rule.selectors) {
      if (selector.trim().startsWith('[')) {
        found.push(`${file}:${rule.source?.start?.line} ${selector.trim()}`)
      }
    }
  })
  return found
}

describe('CSS Modules', () => {
  it('finds the CSS Modules to check', () => {
    expect(moduleCssFiles().length).toBeGreaterThan(0)
  })

  it('prefixes attribute-only selectors with the root class', () => {
    const offenders = moduleCssFiles().flatMap((file) =>
      attributeOnlySelectors(file, readFileSync(path.join(ROOT, file), 'utf8')),
    )
    expect(offenders).toEqual([])
  })

  it('flags an unprefixed attribute selector', () => {
    expect(
      attributeOnlySelectors(
        'example.module.css',
        ".root[data-theme-variant='forge'] .cell { color: red }\n[data-theme-variant='forge'] .cell, .other { color: blue }",
      ),
    ).toEqual(["example.module.css:2 [data-theme-variant='forge'] .cell"])
  })

  it('checks rules inside @media but not rules nested under a class', () => {
    expect(
      attributeOnlySelectors(
        'example.module.css',
        '.root {\n  [data-active] .cell { color: red }\n}\n@media (width < 600px) {\n  [data-active] .cell { color: blue }\n}',
      ),
    ).toEqual(['example.module.css:5 [data-active] .cell'])
  })
})
