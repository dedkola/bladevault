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

// The package layout behind the 2.6.x Windows failure: the injection alias
// needs utils and core, utils needs core and conventions, core needs
// conventions, and the top-level core is a stub of another version. Nesting
// each dependency under the one that needs it made paths too long for the
// Windows installer.
function makeChainProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bladevault-runtime-'))
  tempDirs.push(root)
  const standalone = path.join(root, '.next', 'standalone')
  const nodeModules = path.join(standalone, 'node_modules')
  fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true })

  writePackage(path.join(nodeModules, '@acme', 'core'), {
    name: '@acme/core',
    version: '1.0.0',
  })
  const nested = path.join(nodeModules, '@acme', 'framework', 'node_modules')
  writePackage(
    path.join(nested, '@acme', 'conventions'),
    { name: '@acme/conventions', version: '2.0.0', main: 'index.js' },
    { 'index.js': 'module.exports = { conventions: 2 }' },
  )
  writePackage(
    path.join(nested, '@acme', 'core'),
    {
      name: '@acme/core',
      version: '2.0.0',
      main: 'index.js',
      dependencies: { '@acme/conventions': '2.0.0' },
    },
    {
      'index.js':
        "module.exports = { version: 2, ...require('@acme/conventions') }",
    },
  )
  writePackage(
    path.join(nested, '@acme', 'utils'),
    {
      name: '@acme/utils',
      version: '2.0.0',
      main: 'index.js',
      dependencies: { '@acme/core': '2.0.0', '@acme/conventions': '2.0.0' },
    },
    { 'index.js': "module.exports = require('@acme/core')" },
  )
  const injection = path.join(nested, '@acme', 'injection')
  writePackage(
    injection,
    {
      name: '@acme/injection',
      version: '2.0.0',
      // core first, so its dependencies are placed before utils' are.
      dependencies: { '@acme/core': '2.0.0', '@acme/utils': '2.0.0' },
      exports: { './register': './register.js' },
    },
    {
      'register.js': `const core = require('@acme/utils')
if (core.version !== 2 || core.conventions !== 2) throw new Error('wrong core')`,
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
  fs.symlinkSync(path.relative(path.dirname(alias), injection), alias, 'dir')
  write(
    path.join(standalone, '.next', 'server', 'chunks', 'instrumentation.js'),
    'x("@acme/injection-0123456789abcdef/register")',
  )
  return { root, standalone, nested, alias }
}

function listVendoredPackages(alias: string) {
  return fs
    .globSync('**/package.json', { cwd: alias })
    .filter((file) => file !== 'package.json')
    .map((file) => path.dirname(file).split(path.sep).join('/'))
    .sort()
}

// verifyServerExternals only reports missing modules, so load register
// directly to catch a wrong version too.
function loadRegister(alias: string) {
  loadCommonJs(path.join(alias, 'register.js'))
}

function needConventions3(nested: string) {
  writePackage(
    path.join(nested, '@acme', 'utils', 'node_modules', '@acme', 'conventions'),
    { name: '@acme/conventions', version: '3.0.0', main: 'index.js' },
    { 'index.js': 'module.exports = { conventions: 3 }' },
  )
  write(
    path.join(nested, '@acme', 'utils', 'index.js'),
    `if (require('@acme/conventions').conventions !== 3) throw new Error('wrong conventions')
module.exports = require('@acme/core')`,
  )
}

describe('desktop runtime dependencies', () => {
  it('vendors each dependency once, flat in the alias', () => {
    const { root, alias } = makeChainProject()

    runtimeDeps.syncDesktopRuntimeDeps(root)

    loadRegister(alias)
    expect(listVendoredPackages(alias)).toEqual([
      'node_modules/@acme/conventions',
      'node_modules/@acme/core',
      'node_modules/@acme/utils',
    ])
  })

  it('nests a dependency only when the flat slot holds another version', () => {
    const { root, nested, alias } = makeChainProject()
    // utils now needs its own conventions 3, while core keeps 2.
    needConventions3(nested)

    runtimeDeps.syncDesktopRuntimeDeps(root)

    expect(listVendoredPackages(alias)).toEqual([
      'node_modules/@acme/conventions',
      'node_modules/@acme/core',
      'node_modules/@acme/utils',
      'node_modules/@acme/utils/node_modules/@acme/conventions',
    ])
    loadRegister(alias)
  })

  it('keeps a flat slot free when a package resolves it outside the alias', () => {
    const { root, standalone, nested, alias } = makeChainProject()
    // The top-level conventions is the one core needs, so core loads it from
    // outside the alias. utils needs conventions 3: a flat copy of that
    // would hand core the wrong one.
    fs.renameSync(
      path.join(nested, '@acme', 'conventions'),
      path.join(standalone, 'node_modules', '@acme', 'conventions'),
    )
    needConventions3(nested)

    runtimeDeps.syncDesktopRuntimeDeps(root)

    expect(listVendoredPackages(alias)).toEqual([
      'node_modules/@acme/core',
      'node_modules/@acme/utils',
      'node_modules/@acme/utils/node_modules/@acme/conventions',
    ])
    loadRegister(alias)
  })

  it('fails when a packaged path is too long for the Windows installer', () => {
    // The next update's uninstaller moves files into
    // C:\Users\<20 characters>\AppData\Local\Temp\nsXXXX.tmp\old-install\,
    // which leaves 186 of Windows' 259 characters.
    expect(runtimeDeps.MAX_PACKAGED_PATH_LENGTH).toBe(186)

    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bladevault-runtime-'))
    tempDirs.push(root)
    const standalone = path.join(root, 'standalone')
    write(path.join(standalone, 'server.js'), '')
    const deep = path.join(standalone, 'node_modules', 'x'.repeat(40), 'a.js')
    write(deep, '')

    const [longest] = runtimeDeps.listPackagedPathLengths(standalone)
    expect(longest.file).toBe(
      path.join(
        'resources',
        'app.asar.unpacked',
        '.next',
        'standalone',
        'node_modules',
        'x'.repeat(40),
        'a.js',
      ),
    )
    expect(() =>
      runtimeDeps.verifyPackagedPathLengths(standalone, longest.length),
    ).not.toThrow()
    expect(() =>
      runtimeDeps.verifyPackagedPathLengths(standalone, longest.length - 1),
    ).toThrow(/1 packaged server file path\(s\) are longer than/)
  })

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
