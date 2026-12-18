import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// AGENTS.md: Electron keeps renderer isolation, sandboxing and disabled Node
// integration. Every webPreferences block in electron/ must say so outright.

const ELECTRON = path.resolve(__dirname, '../../electron')

const sources = readdirSync(ELECTRON, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.(c?js|mjs)$/.test(file))
  .map((file) => ({
    file,
    source: readFileSync(path.join(ELECTRON, file), 'utf8'),
  }))

// The `{ ... }` object after each `webPreferences:`.
function webPreferenceBlocks(source: string): string[] {
  const blocks: string[] = []
  for (const match of source.matchAll(/webPreferences\s*:\s*\{/g)) {
    const start = match.index + match[0].length - 1
    let depth = 0
    for (let i = start; i < source.length; i++) {
      if (source[i] === '{') depth++
      if (source[i] === '}' && --depth === 0) {
        blocks.push(source.slice(start, i + 1))
        break
      }
    }
  }
  return blocks
}

const blocks = sources.flatMap(({ file, source }) =>
  webPreferenceBlocks(source).map((block) => ({ file, block })),
)

describe('Electron webPreferences', () => {
  it('finds the windows and views to check', () => {
    expect(blocks.length).toBeGreaterThanOrEqual(3)
  })

  it.each(blocks)(
    '$file keeps isolation, sandboxing and no Node integration',
    ({ block }) => {
      expect(block).toMatch(/contextIsolation\s*:\s*true/)
      expect(block).toMatch(/nodeIntegration\s*:\s*false/)
      expect(block).toMatch(/sandbox\s*:\s*true/)
    },
  )

  it('never turns a protection off anywhere in electron/', () => {
    const unsafe =
      /contextIsolation\s*:\s*false|nodeIntegration(InWorker|InSubFrames)?\s*:\s*true|sandbox\s*:\s*false|webSecurity\s*:\s*false|allowRunningInsecureContent\s*:\s*true/
    expect(
      sources
        .filter(({ source }) => unsafe.test(source))
        .map(({ file }) => file),
    ).toEqual([])
  })
})
