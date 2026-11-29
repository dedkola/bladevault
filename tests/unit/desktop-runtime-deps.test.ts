import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'

const loadCommonJs = createRequire(import.meta.url)
const runtimeDeps = loadCommonJs('../../scripts/sync-desktop-runtime-deps.cjs')

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function write(file: string, contents: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, contents)
}

function writePackage(
  dir: string,
  pkg: Record<string, unknown>,
  files: Record<string, string> = {},
) {
  write(path.join(dir, 'package.json'), JSON.stringify(pkg))
  for (const [file, contents] of Object.entries(files)) {
    write(path.join(dir, file), contents)
  }
}

// The layout that broke the 2.6.3 Windows build: a traced alias of a package
// nested under another package, which needs the nested version of its
// dependency, while the top-level copy of that dependency is a trace stub.
function makeProject({ aliasAsCopy }: { aliasAsCopy: boolean }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bladevault-runtime-'))
  tempDirs.push(root)
  const standalone = path.join(root, '.next', 'standalone')
  const nodeModules = path.join(standalone, 'node_modules')

  fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true })
  writePackage(path.join(nodeModules, '@acme', 'core'), {
    name: '@acme/core',
    version: '1.0.0',
    main: 'index.js',
  })
  const nested = path.join(nodeModules, '@acme', 'framework', 'node_modules')
  writePackage(
    path.join(nested, '@acme', 'core'),
    { name: '@acme/core', version: '2.0.0', main: 'index.js' },
    { 'index.js': 'module.exports = { version: 2 }' },
  )
  const injection = path.join(nested, '@acme', 'injection')
  writePackage(
    injection,
    {
      name: '@acme/injection',
      version: '2.0.0',
      dependencies: { '@acme/core': '2.0.0' },
      exports: { './register': './register.js' },
    },
    {
      'register.js':
        "if (require('@acme/core').version !== 2) throw new Error('wrong core')",
    },
  )

  const alias = path.join(
    standalone,
    '.next',
    'node_modules',
    '@acme',
    'injection-0123456789abcdef',
  )
  fs.mkdirSync(path.dirname(alias), { recursive: true })
  if (aliasAsCopy) {
    fs.cpSync(injection, alias, { recursive: true })
  } else {
    fs.symlinkSync(path.relative(path.dirname(alias), injection), alias, 'dir')
  }

  write(
    path.join(standalone, '.next', 'server', 'chunks', 'instrumentation.js'),
    'x("@acme/injection-0123456789abcdef/register")',
  )
  return { root, standalone, alias }
}

describe('desktop runtime dependencies', () => {
  it('fails the check when a copied alias picks up the wrong dependency', () => {
    const { standalone } = makeProject({ aliasAsCopy: true })
    const aliases = runtimeDeps.listTracedAliases(
      path.join(standalone, '.next', 'node_modules'),
    )

    expect(() =>
      runtimeDeps.verifyServerExternals(standalone, aliases),
    ).toThrow(/@acme\/injection-0123456789abcdef\/register: Cannot find module/)
  })

  it.each([
    ['a symlink', false],
    ['a plain copy', true],
  ])(
    'makes a scoped alias that is %s load its own dependencies',
    (_, aliasAsCopy) => {
      const { root, alias } = makeProject({ aliasAsCopy })

      runtimeDeps.syncDesktopRuntimeDeps(root)

      expect(fs.lstatSync(alias).isSymbolicLink()).toBe(false)
      const core = path.join(alias, 'node_modules', '@acme', 'core')
      expect(
        JSON.parse(fs.readFileSync(path.join(core, 'package.json'), 'utf8'))
          .version,
      ).toBe('2.0.0')
      expect(fs.existsSync(path.join(core, 'index.js'))).toBe(true)
    },
  )
})
