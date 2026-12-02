const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

const packagesToSync = [
  'better-sqlite3',
  'playwright',
  'playwright-core',
  'sharp',
  '@img',
  'fsevents',
]

function getPaths(projectRoot) {
  const standaloneDir = path.join(projectRoot, '.next', 'standalone')
  return {
    rootNodeModules: path.join(projectRoot, 'node_modules'),
    standaloneDir,
    standaloneNodeModules: path.join(standaloneDir, 'node_modules'),
    tracedNodeModules: path.join(standaloneDir, '.next', 'node_modules'),
  }
}

function syncPackage(packageName, { rootNodeModules, standaloneNodeModules }) {
  const source = path.join(rootNodeModules, packageName)
  const destination = path.join(standaloneNodeModules, packageName)

  if (!fs.existsSync(source)) {
    return
  }

  fs.rmSync(destination, { force: true, recursive: true })
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.cpSync(source, destination, {
    force: true,
    recursive: true,
  })
}

function readPackageJson(packageDir) {
  try {
    return JSON.parse(
      fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'),
    )
  } catch {
    return null
  }
}

function copyPackage(source, destination) {
  fs.rmSync(destination, { force: true, recursive: true })
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.cpSync(source, destination, {
    dereference: true,
    force: true,
    recursive: true,
  })
}

// Turbopack names its externals aliases `<name>-<hash>` and can put them in a
// scope directory, e.g. `@sentry/server-runtime-injection-<hash>`.
function listTracedAliases(tracedNodeModules) {
  if (!fs.existsSync(tracedNodeModules)) {
    return []
  }

  const aliases = []
  for (const entry of fs.readdirSync(tracedNodeModules)) {
    const entryPath = path.join(tracedNodeModules, entry)
    if (!entry.startsWith('@')) {
      aliases.push(entryPath)
      continue
    }
    const stats = fs.lstatSync(entryPath)
    if (!stats.isDirectory() || stats.isSymbolicLink()) {
      continue
    }
    for (const scoped of fs.readdirSync(entryPath)) {
      aliases.push(path.join(entryPath, scoped))
    }
  }
  return aliases
}

// Node's lookup: the nearest `node_modules/<name>` walking up from `fromDir`,
// stopping after `stopDir` when one is given.
function findPackageDir(name, fromDir, stopDir) {
  let dir = fromDir
  for (;;) {
    if (path.basename(dir) !== 'node_modules') {
      const candidate = path.join(dir, 'node_modules', name)
      if (fs.existsSync(path.join(candidate, 'package.json'))) {
        return candidate
      }
    }
    const parent = path.dirname(dir)
    if (dir === stopDir || parent === dir) {
      return null
    }
    dir = parent
  }
}

function listPackageDirs(nodeModulesDir) {
  if (!fs.existsSync(nodeModulesDir)) {
    return []
  }
  const dirs = []
  for (const entry of fs.readdirSync(nodeModulesDir)) {
    if (entry.startsWith('.')) {
      continue
    }
    const entryPath = path.join(nodeModulesDir, entry)
    if (entry.startsWith('@')) {
      for (const scoped of fs.readdirSync(entryPath)) {
        dirs.push(path.join(entryPath, scoped))
      }
    } else {
      dirs.push(entryPath)
    }
  }
  return dirs
}

// Finds an installed copy of `name@version` anywhere in the standalone tree,
// preferring one that ships more than a package.json.
function findInstalledPackage(name, version, nodeModulesDir) {
  const matches = []
  const visit = (dir) => {
    for (const packageDir of listPackageDirs(dir)) {
      const pkg = readPackageJson(packageDir)
      if (pkg && pkg.name === name && pkg.version === version) {
        matches.push(packageDir)
      }
      visit(path.join(packageDir, 'node_modules'))
    }
  }
  visit(nodeModulesDir)
  return (
    matches.find((dir) => fs.readdirSync(dir).length > 1) || matches[0] || null
  )
}

// A vendored package gets its own dependencies placed by vendorDependencies,
// so its nested node_modules is left behind: copying it would bring back the
// deep layout the flat placement avoids.
function copyPackageWithoutNodeModules(source, destination) {
  const ownNodeModules = path.join(source, 'node_modules')
  fs.rmSync(destination, { force: true, recursive: true })
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.cpSync(source, destination, {
    dereference: true,
    force: true,
    recursive: true,
    filter: (file) => file !== ownNodeModules,
  })
}

function isInside(file, dir) {
  const relative = path.relative(dir, file)
  return (
    relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
  )
}

function packageDependencies(packageDir) {
  const pkg = readPackageJson(packageDir)
  if (!pkg) {
    return []
  }
  return Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })
}

// A copied alias resolves its dependencies from its new location, so it can
// pick up another version, or a trace stub that only holds package.json.
// Copy every dependency that would resolve differently into the alias, so it
// loads the same files the real package would.
//
// Dependencies go flat into the alias's own node_modules, nested under the
// package that needs one only when that slot already holds another copy.
// Nesting each level made paths so deep that the Windows installer, which
// can't write paths over 260 characters, dropped files for users with longer
// user names, and the server couldn't start.
function vendorDependencies(aliasSourceDir, aliasDir, standaloneDir) {
  const aliasNodeModules = path.join(aliasDir, 'node_modules')
  // Each vendored copy, by the real package it was copied from.
  const placed = new Map()
  // Flat slots a package already resolves through to a copy outside the
  // alias: filling one would change what that package loads.
  const reserved = new Set()
  const queue = [{ source: fs.realpathSync(aliasSourceDir), copy: aliasDir }]

  while (queue.length > 0) {
    const { source, copy } = queue.shift()

    for (const name of packageDependencies(source)) {
      const expected = findPackageDir(name, source)
      if (!expected) {
        continue
      }
      const realExpected = fs.realpathSync(expected)
      const flat = path.join(aliasNodeModules, name)
      const actual = findPackageDir(name, copy, standaloneDir)
      if (
        actual &&
        (fs.realpathSync(actual) === realExpected ||
          placed.get(actual) === realExpected)
      ) {
        if (!isInside(actual, aliasDir)) {
          reserved.add(flat)
        }
        continue
      }

      // The alias's own dependencies come first (breadth first), so its
      // slots are never taken; a deeper package only gets a free one.
      const flatIsFree =
        copy === aliasDir ||
        (!reserved.has(flat) && !fs.existsSync(path.join(flat, 'package.json')))
      const destination = flatIsFree
        ? flat
        : path.join(copy, 'node_modules', name)
      copyPackageWithoutNodeModules(expected, destination)
      placed.set(destination, realExpected)
      queue.push({ source: realExpected, copy: destination })
    }
  }
}

// Windows paths stop at 259 characters. The installer first unpacks the app
// to `%TEMP%\nsXXXX.tmp\7z-out\` and then copies it to
// `%LOCALAPPDATA%\Programs\BladeVault\`; a file whose path is longer at
// either step is silently left out. The temp folder is the longer prefix:
// `C:\Users\<name>\AppData\Local\Temp\nsXXXX.tmp\7z-out\` is 48 characters
// plus the user name, which Windows caps at 20 characters.
//
// The next update is tighter still: its installer runs this version's
// uninstaller, which moves every file into `%TEMP%\nsXXXX.tmp\old-install\`
// (5 characters longer than `7z-out\`) and stops with exit code 2 when one
// can't be moved, so the update fails. That is the prefix the limit uses.
const WINDOWS_MAX_PATH = 259
const WINDOWS_INSTALL_PREFIX = 53 + 20
const MAX_PACKAGED_PATH_LENGTH = WINDOWS_MAX_PATH - WINDOWS_INSTALL_PREFIX
// Where the standalone server sits inside the installed app.
const PACKAGED_STANDALONE_PREFIX = path.join(
  'resources',
  'app.asar.unpacked',
  '.next',
  'standalone',
)

// The packaged path of every file in the standalone server, longest first.
function listPackagedPathLengths(standaloneDir) {
  const files = []
  const visit = (dir, packaged) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const entryPath = path.join(dir, entry.name)
      const packagedPath = path.join(packaged, entry.name)
      if (entry.isDirectory()) {
        visit(entryPath, packagedPath)
      } else if (entry.isFile()) {
        files.push(packagedPath)
      }
    }
  }
  if (fs.existsSync(standaloneDir)) {
    visit(standaloneDir, PACKAGED_STANDALONE_PREFIX)
  }
  return files
    .map((file) => ({ file, length: file.length }))
    .sort((a, b) => b.length - a.length)
}

// Fails the build when a file of the packaged server would be too long for
// the Windows installer to write.
function verifyPackagedPathLengths(
  standaloneDir,
  maxLength = MAX_PACKAGED_PATH_LENGTH,
) {
  const tooLong = listPackagedPathLengths(standaloneDir).filter(
    ({ length }) => length > maxLength,
  )
  if (tooLong.length > 0) {
    throw new Error(
      `${tooLong.length} packaged server file path(s) are longer than ${maxLength} characters, so for some user names the Windows installer would leave them out or the next update couldn't replace them:\n${tooLong
        .slice(0, 10)
        .map(({ file, length }) => `  - ${length}: ${file}`)
        .join('\n')}`,
    )
  }
}

function materializeTracedAliases({
  standaloneDir,
  standaloneNodeModules,
  tracedNodeModules,
}) {
  const materialized = []

  for (const aliasPath of listTracedAliases(tracedNodeModules)) {
    const stats = fs.lstatSync(aliasPath)
    let sourceDir = null

    if (stats.isSymbolicLink()) {
      const linkTarget = fs.readlinkSync(aliasPath)
      sourceDir = path.resolve(path.dirname(aliasPath), linkTarget)

      if (!fs.existsSync(sourceDir)) {
        throw new Error(
          `Missing traced dependency target for ${aliasPath}: ${sourceDir}`,
        )
      }

      copyPackage(sourceDir, aliasPath)
    } else if (stats.isDirectory()) {
      // Already a plain copy. Find the package it came from so its
      // dependencies can be fixed the same way.
      const pkg = readPackageJson(aliasPath)
      if (pkg && pkg.name && pkg.version) {
        sourceDir = findInstalledPackage(
          pkg.name,
          pkg.version,
          standaloneNodeModules,
        )
      }
    } else {
      continue
    }

    if (sourceDir) {
      vendorDependencies(sourceDir, aliasPath, standaloneDir)
    }
    materialized.push(aliasPath)
  }

  return materialized
}

// The ids the server's chunks load from `.next/node_modules`, such as
// `@sentry/server-runtime-injection-<hash>/register`.
function listExternalSpecifiers(standaloneDir, aliases) {
  const serverDir = path.join(standaloneDir, '.next', 'server')
  const aliasNames = aliases.map((aliasPath) =>
    path
      .relative(path.join(standaloneDir, '.next', 'node_modules'), aliasPath)
      .split(path.sep)
      .join('/'),
  )
  if (aliasNames.length === 0 || !fs.existsSync(serverDir)) {
    return []
  }

  const escaped = aliasNames.map((name) =>
    name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  )
  const pattern = new RegExp(
    `["'](${escaped.join('|')})((?:/[A-Za-z0-9._@-]+)*)["']`,
    'g',
  )
  const specifiers = new Set()
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const entryPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        visit(entryPath)
      } else if (entry.name.endsWith('.js')) {
        const source = fs.readFileSync(entryPath, 'utf8')
        for (const match of source.matchAll(pattern)) {
          specifiers.add(match[1] + match[2])
        }
      }
    }
  }
  visit(serverDir)
  return [...specifiers].sort()
}

// Fails the build when the packaged server can't find a module that one of
// its externals needs. Otherwise the desktop server only fails when it starts
// on someone's machine. Each external is loaded the way the server loads it,
// in a separate process. Errors other than a missing module (such as a native
// module built for Electron) are not this check's concern.
function verifyServerExternals(standaloneDir, aliases) {
  const specifiers = listExternalSpecifiers(standaloneDir, aliases)
  if (specifiers.length === 0) {
    return []
  }

  const fromFile = path.join(standaloneDir, '.next', 'server', 'index.js')
  const script = `
    const { createRequire } = require('module')
    const [fromFile, ...specifiers] = process.argv.slice(1)
    const load = createRequire(fromFile)
    const missing = []
    for (const id of specifiers) {
      try {
        load(id)
      } catch (error) {
        if (error && (error.code === 'MODULE_NOT_FOUND' || error.code === 'ERR_MODULE_NOT_FOUND')) {
          missing.push(id + ': ' + String(error.message).split('\\n')[0])
        }
      }
    }
    process.stdout.write(JSON.stringify(missing))
    process.exit(0)
  `
  const result = spawnSync(
    process.execPath,
    ['-e', script, fromFile, ...specifiers],
    {
      cwd: standaloneDir,
      encoding: 'utf8',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      timeout: 60000,
    },
  )

  let missing
  try {
    missing = JSON.parse(result.stdout)
  } catch {
    throw new Error(
      `Couldn't check the packaged server's externals:\n${result.stderr || result.error || 'no output'}`,
    )
  }

  if (missing.length > 0) {
    throw new Error(
      `The packaged server can't load some of its externals:\n${missing
        .map((problem) => `  - ${problem}`)
        .join('\n')}`,
    )
  }
  return specifiers
}

function syncDesktopRuntimeDeps(projectRoot = process.cwd()) {
  const paths = getPaths(projectRoot)

  if (!fs.existsSync(paths.standaloneNodeModules)) {
    throw new Error(
      `Missing standalone node_modules at ${paths.standaloneNodeModules}. Run "npm run build:desktop" first.`,
    )
  }

  for (const packageName of packagesToSync) {
    syncPackage(packageName, paths)
  }

  const aliases = materializeTracedAliases(paths)
  verifyServerExternals(paths.standaloneDir, aliases)
  // Only the Windows installer has the path limit; macOS builds also carry
  // Electron.app's deep framework paths, which never reach Windows.
  if (process.platform === 'win32') {
    verifyPackagedPathLengths(paths.standaloneDir)
  }
  return aliases
}

module.exports = {
  MAX_PACKAGED_PATH_LENGTH,
  findPackageDir,
  listPackagedPathLengths,
  listTracedAliases,
  materializeTracedAliases,
  listExternalSpecifiers,
  syncDesktopRuntimeDeps,
  verifyPackagedPathLengths,
  verifyServerExternals,
}

if (require.main === module) {
  syncDesktopRuntimeDeps()
}
