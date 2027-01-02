// Run after pnpm build. Only synthetic worktrees are scanned.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { execFileSync, spawnSync } from 'node:child_process'
import console from 'node:console'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, platform, release, tmpdir, totalmem } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL, URL } from 'node:url'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
  options: { automation: { type: 'boolean' }, cli: { type: 'string' } },
  allowPositionals: true,
})
const cli = values.cli
  ? resolve(values.cli)
  : fileURLToPath(new URL('../dist/cli.js', import.meta.url))
const sizes = positionals.length ? positionals.map(Number) : [5, 250, 1000, 3000]
assert(sizes.every((size) => Number.isInteger(size) && size >= 5 && size <= 10000))
const ui = 'src/ui/total.ts'
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
env.GIT_CONFIG_NOSYSTEM = '1'
env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null'
const fixture = (path) =>
  readFileSync(new URL('../examples/checkout/' + path, import.meta.url), 'utf8')
const copy =
  "import '../db/prices.js'\n" +
  fixture('src/orders/quote.ts')
    .replace("'./round.js'", "'../orders/round.js'")
    .replace('function quote', 'function total')

function createProject(root, size) {
  const git = (...args) => execFileSync('git', args, { cwd: root, env, timeout: 60000 })
  git('init', '--quiet', '--template=')
  function put(path, contents) {
    const target = join(root, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, contents)
  }
  for (const file of [
    ui,
    'src/db/prices.ts',
    'src/orders/quote.ts',
    'src/orders/delivery.ts',
    'src/orders/round.ts',
    'codeguard.config.json',
    'docs/decisions/0001-pricing.md',
  ]) {
    put(file, fixture(file))
  }
  for (let i = 0; i < size - 5; i++) {
    const group = Math.floor(i / 50)
    const pkg = 'packages/pkg' + group + '/'
    const n = i % 50
    if (n === 0) put(pkg + 'package.json', JSON.stringify({ name: 'pkg' + group }))
    if (size >= 1000 && group % 4 === 3) {
      const head = n ? 'from .f' + (n - 1) + ' import price\n' : 'price = 0\n'
      put(pkg + 'f' + n + '.py', head + 'price = price + ' + i + '\n')
    } else {
      const head = n
        ? "import { price as prev } from './f" + (n - 1) + ".js'\n"
        : 'const prev = 0\n'
      put(pkg + 'f' + n + '.ts', head + 'export const price = prev + ' + i + '\n')
    }
  }
  git('add', '-A')
  git(
    '-c',
    'user.email=benchmark@example.invalid',
    '-c',
    'user.name=Fixture',
    'commit',
    '--quiet',
    '-m',
    'Synthetic baseline',
  )
}

// Report the CLI process only. Wall time includes startup, Git and I/O.
const metrics = `import process from 'node:process'
process.on('exit', () => {
  const { user, system } = process.cpuUsage()
  process.stderr.write('BENCH ' + JSON.stringify({
    cpuMs: Math.round((user + system) / 1000),
    peakMiB: Math.round(process.resourceUsage().maxRSS / 1024),
  }))
})`

function command(cwd, ...args) {
  const start = performance.now()
  const result = spawnSync(
    process.execPath,
    ['--import=data:text/javascript,' + encodeURIComponent(metrics), cli, ...args],
    { cwd, env, encoding: 'utf8', timeout: 120000, windowsHide: true },
  )
  const wallMs = Math.round(performance.now() - start)
  if (result.error) throw result.error
  const expected = args[0] === 'review' ? 1 : 0
  assert.equal(result.status, expected, result.stderr + result.stdout.slice(0, 500))
  const { stdout } = result
  const usage = JSON.parse(result.stderr.split('BENCH ').at(-1))
  return { stdout, stats: { wallMs, ...usage, outputBytes: Buffer.byteLength(stdout) } }
}

const rules = ['architecture.forbidden-import', 'duplication.function']
const detected = (report) =>
  rules.every((rule) => report.findings.some((f) => f.rule === rule && f.path === ui))

async function watch(root, size) {
  const { automationDirectory } = await import(
    pathToFileURL(join(dirname(cli), 'core/automation.js'))
  )
  const dir = automationDirectory(root)
  async function waitForScan(matches) {
    const deadline = performance.now() + 60000
    do {
      await sleep(25)
      try {
        const report = JSON.parse(readFileSync(join(dir, 'scan.json'), 'utf8'))
        if (report.sourceCount === size && matches(report)) return report
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
    } while (performance.now() < deadline)
    throw new Error('No matching automatic scan within 60 s')
  }
  try {
    const start = performance.now()
    const launch = command(root, 'enable', '--monitor-only', '--format', 'json')
    const initial = await waitForScan((scan) => scan.summary.error === 0)
    const readyMs = Math.round(performance.now() - start)
    const edit = performance.now()
    writeFileSync(join(root, ui), copy)
    const rescan = await waitForScan(detected)
    const detectionMs = Math.round(performance.now() - edit)
    const repair = performance.now()
    writeFileSync(join(root, ui), fixture(ui))
    await waitForScan(
      (scan) =>
        scan.at !== rescan.at &&
        scan.summary.error === 0 &&
        !scan.findings.some((f) => rules.includes(f.rule) && f.path === ui),
    )
    return {
      enableMs: launch.stats.wallMs,
      readyMs,
      initialScanMs: initial.durationMs,
      detectionMs,
      recoveryMs: Math.round(performance.now() - repair),
      rescanMs: rescan.durationMs,
      cpuMs: rescan.cpuMs,
      rssMiB: Math.round(rescan.rssBytes / 1048576),
      cache: rescan.cache,
    }
  } finally {
    const stopped = JSON.parse(command(root, 'disable', '--format', 'json').stdout)
    assert.equal(stopped.automation.running, false)
  }
}

async function sample(root, size) {
  createProject(root, size)
  const start = command(root, '--version')
  const initial = command(root, 'check', '--format', 'json')
  assert.equal(JSON.parse(initial.stdout).summary.sources, size)
  const context = command(root, 'context', '--changes', '--focus', ui)
  assert.match(context.stdout, /src\/orders\/quote\.ts/)
  writeFileSync(join(root, ui), copy)
  const review = command(root, 'review', '--format', 'json')
  assert(detected(JSON.parse(review.stdout)), 'Expected the duplicate and the forbidden import')
  writeFileSync(join(root, ui), fixture(ui))
  return {
    size,
    version: start.stdout.trim(),
    startup: start.stats,
    check: initial.stats,
    context: context.stats,
    review: review.stats,
    watch: values.automation ? await watch(root, size) : undefined,
  }
}

console.log(
  JSON.stringify({
    platform: platform(),
    release: release(),
    node: process.version,
    git: execFileSync('git', ['--version'], { encoding: 'utf8' }).trim(),
    cpu: cpus()[0]?.model.trim(),
    ramGiB: Math.round(totalmem() / 2 ** 30),
  }),
)
for (const size of sizes) {
  const temp = realpathSync.native(tmpdir())
  const sandbox = realpathSync.native(mkdtempSync(join(temp, 'codeguard-benchmark-')))
  const root = join(sandbox, 'project')
  const home = join(sandbox, 'home')
  try {
    mkdirSync(root)
    mkdirSync(home)
    // Isolate the monitor's state as well as the repository.
    process.env.HOME = process.env.USERPROFILE = env.HOME = env.USERPROFILE = home
    console.log(JSON.stringify(await sample(root, size)))
  } finally {
    assert.equal(dirname(realpathSync.native(sandbox)), temp)
    rmSync(sandbox, { recursive: true, force: true, maxRetries: 5 })
  }
}
