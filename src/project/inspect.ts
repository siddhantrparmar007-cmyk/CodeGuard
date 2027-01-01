import type { Config } from '../config/index.js'
import type { Reader } from '../core/types.js'
import { isManifest, parseManifest } from '../core/manifest.js'
import { prose } from '../core/text.js'
import { languageCoverage } from '../core/languages.js'

export function inspectProject(paths: string[], read: Reader) {
  const files = new Set(paths)
  const pkg = parseManifest(read('package.json'))
  const lockfiles = [
    'pnpm-lock.yaml',
    'yarn.lock',
    'package-lock.json',
    'npm-shrinkwrap.json',
    'bun.lock',
    'bun.lockb',
  ]
  const locks = lockfiles.filter((path) => files.has(path))
  const packageManager =
    pkg?.packageManager?.match(/^(npm|pnpm|yarn|bun)@/)?.[1] ??
    (locks.length === 1 ? locks[0]?.split(/[-.]/)[0]?.replace(/^package$/, 'npm') : undefined)
  const technologies: string[] = languageCoverage(paths).map((c) => c.name)
  const manifests = paths.filter(isManifest).slice(0, 16)
  const directories = [
    ...new Set(
      paths
        .filter((p) => !p.startsWith('.') && p.includes('/'))
        .map((p) => p.slice(0, p.indexOf('/'))),
    ),
  ].slice(0, 20)
  for (const lib of [
    'react',
    'next',
    'vue',
    'svelte',
    '@angular/core',
    'express',
    'fastify',
    'vite',
    'vitest',
    'jest',
    'eslint',
  ]) {
    if (pkg?.dependencyNames.has(lib)) technologies.push(lib)
  }
  const scripts = (pkg?.scriptNames ?? [])
    .filter((k) => /^[\w:.-]{1,48}$/.test(k))
    .sort()
    .slice(0, 20)
  const tooling = paths
    .filter((path) =>
      /^(?:tsconfig[^/]*\.json|jsconfig.json|(?:vite|eslint|vitest|jest|next)\.config\.[a-z]+|\.eslintrc(?:\.[a-z]+)?)$/.test(
        path,
      ),
    )
    .slice(0, 12)
  const description = prose(pkg?.description)
  const readme = read('README.md')
    ?.split(/\r?\n/)
    .find((line) => /^[\p{L}]/u.test(line))
  const purpose = description ?? prose(readme)
  return {
    purpose: purpose
      ? { text: purpose, source: description ? 'package.json' : 'README.md' }
      : undefined,
    packageManager: packageManager ?? 'unknown',
    locks,
    technologies,
    directories,
    manifests,
    scripts,
    tooling,
    warnings:
      files.has('package.json') && !pkg ? ['Could not read valid package.json metadata.'] : [],
  }
}

export function enabledChecks(config: Config) {
  return [
    ...Object.entries(config.checks)
      .filter(([, enabled]) => enabled)
      .map(([id]) => (id === 'maxComplexity' ? 'complexity' : id)),
    ...(config.architecture.contracts.length ? ['contracts'] : []),
    ...config.commands.map((c) => 'command.' + c.id),
    ...(config.security.npmAudit ? ['security.npmAudit'] : []),
    ...(config.security.gitleaks ? ['security.gitleaks'] : []),
  ]
}

export function decisions(paths: string[], read: Reader) {
  return paths
    .filter((p) => /^docs\/decisions\/[\w.-]+\.md$/i.test(p))
    .sort()
    .slice(-8)
    .map((path) => {
      const text = read(path)
      const title = prose(text?.match(/^#\s+(.+)$/m)?.[1])
      const decision = prose(text?.match(/^## +Decision\s*\r?\n+([^\r\n]+)/im)?.[1])
      const status = prose(text?.match(/^(?:## +)?Status[: \r\n]+([^\r\n]+)/im)?.[1])
      return { path, title, status, decision }
    })
}
