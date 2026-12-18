import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { describe, expect, it } from 'vitest'
import { config } from '@/proxy'

// AGENTS.md: preserve App Lock and the write/restore guards. proxy.ts applies
// them to every API route it matches. A route its matcher skips (large
// uploads, which the proxy would truncate) must run the same checks itself
// through withUnproxiedVaultRequest() or guardUnproxiedVaultRequest().

const API = path.resolve(__dirname, '../../app/api')

// A request path that reaches the route file, with sample values for
// [param] segments and route groups removed.
function samplePath(routeFile: string): string {
  const segments = path
    .dirname(routeFile)
    .split(path.sep)
    .filter((segment) => segment !== '.' && !/^\(.*\)$/.test(segment))
    .map((segment) => (segment.startsWith('[') ? 'sample-id' : segment))
  return ['/api', ...segments].join('/')
}

const routes = readdirSync(API, { recursive: true, encoding: 'utf8' })
  .filter((file) => path.basename(file) === 'route.ts')
  .map((file) => ({
    file: `app/api/${file}`,
    url: samplePath(file),
    source: readFileSync(path.join(API, file), 'utf8'),
  }))

const unproxied = routes.filter(
  ({ url }) => !unstable_doesMiddlewareMatch({ config, url }),
)

describe('API routes the proxy skips', () => {
  it('finds the API routes and the ones the proxy skips', () => {
    expect(routes.length).toBeGreaterThan(unproxied.length)
    expect(unproxied.map(({ file }) => file)).toContain(
      'app/api/knives/route.ts',
    )
  })

  it.each(unproxied)('$file runs the vault checks itself', ({ source }) => {
    expect(source).toMatch(
      /\b(withUnproxiedVaultRequest|guardUnproxiedVaultRequest)\(/,
    )
  })
})
