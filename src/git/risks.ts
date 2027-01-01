import { createHash } from 'node:crypto'
import { isManifest, parseManifest } from '../core/manifest.js'
import type { Change, Finding, Reader } from '../core/types.js'

function additions(change: Change, read: Reader, previous: Reader) {
  const existing =
    change.kind === 'added' || change.kind === 'untracked'
      ? new Set<string>()
      : parseManifest(previous(change.path))?.dependencyNames
  const current = parseManifest(read(change.path))?.dependencyNames
  if (!existing || !current) return undefined
  return [...current].filter((name) => !existing.has(name)).sort()
}

function fingerprint(text?: string) {
  if (!text || text.length < 120) return
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length >= 4) return createHash('sha256').update(lines.join('\n')).digest('hex')
}

export function assessChanges(changes: Change[], read: Reader, previous: Reader): Finding[] {
  const findings: Finding[] = []
  function note(
    path: string,
    rule: string,
    evidence: string,
    explanation: string,
    suggestion: string,
    confidence: Finding['confidence'] = 'potential',
  ) {
    findings.push({
      path,
      rule: 'review.' + rule,
      evidence,
      explanation,
      suggestion,
      confidence,
      severity: confidence === 'potential' ? 'warning' : 'info',
    })
  }

  if (changes.length >= 30) {
    note(
      '.',
      'scope',
      changes.length + ' changed paths.',
      'A broad change set may make regressions harder to spot.',
      'Compare the diff with the intended scope. Separate unrelated edits if needed.',
    )
  }
  const removed = new Map<string, string>()
  const code = /\.[cm]?[jt]sx?$/i
  for (const change of changes) {
    if (
      (change.kind === 'deleted' || change.kind === 'renamed') &&
      code.test(change.previousPath ?? change.path)
    ) {
      const hash = fingerprint(previous(change.path))
      if (hash) removed.set(hash, change.previousPath ?? change.path)
    }
  }
  for (const change of changes) {
    const { path, kind, modeChange } = change
    if (removed.size && code.test(path) && ['added', 'untracked', 'renamed'].includes(kind)) {
      const hash = fingerprint(read(path))
      const prior = hash && removed.get(hash)
      if (prior)
        note(
          path,
          'recreated',
          `Matches removed ${prior} after trimming lines and ignoring blank lines.`,
          'This could be an intended move or a replacement that changes how callers reach the same logic.',
          'Verify the new location, update consumers and preserve the original tests.',
        )
    }
    if (modeChange)
      note(
        path,
        'mode',
        modeChange,
        'The Git executable bit changed.',
        'Confirm the permission change was intended.',
        'confirmed',
      )
    if (
      kind === 'deleted' &&
      /(^|\/)(__tests__|tests?|specs?)\/|\.(spec|test)\.[cm]?[jt]sx?$/i.test(path)
    ) {
      note(
        path,
        'deleted-test',
        'Deleted a file under a test path or with a test suffix.',
        'Coverage may be reduced.',
        'Confirm replacement coverage and run the affected tests.',
      )
    }
    if (
      /(^|\/)(auth|security|permissions|crypto|\.env|\.npmrc|\.github\/workflows)([./-]|$)/i.test(
        path,
      )
    ) {
      note(
        path,
        'sensitive',
        kind + ' path matching a security-sensitive convention.',
        'The change may affect access, secrets or automation.',
        'Review permissions, data exposure and relevant tests.',
      )
    }
    if (
      isManifest(path) ||
      /(^|\/)(tsconfig[^/]*\.json|[^/]+\.config\.[^/]+|\.gitignore)$/i.test(path)
    ) {
      note(
        path,
        'configuration',
        kind + ' configuration path.',
        'Project settings can affect other modules.',
        'Check the diff for unintended policy, tooling or runtime changes.',
        'informational',
      )
    }
    if (/(^|\/)package\.json$/.test(path) && kind !== 'deleted') {
      const names = additions(change, read, previous)
      if (names === undefined)
        note(
          path,
          'manifest-unreadable',
          'Cannot compare package manifests.',
          'The current or previous manifest is unreadable, oversized or invalid.',
          'Validate both versions and inspect dependencies manually.',
        )
      else if (names.length > 0)
        note(
          path,
          'dependencies',
          names.length +
            (names.length === 1 ? ' new package name' : ' new package names') +
            ' — ' +
            names
              .slice(0, 12)
              .map((n) => n.slice(0, 100))
              .join(', ') +
            (names.length > 12 ? ' …' : ''),
          'These names were absent from the previous dependency declarations.',
          'Check necessity, provenance and lockfile changes.',
          'confirmed',
        )
    }
    if (
      /(^|\/)index\.[cm]?[jt]sx?$|\.d\.[cm]?ts$/.test(path) &&
      !['added', 'untracked'].includes(kind)
    ) {
      note(
        path,
        'entry-point',
        kind + ' index or declaration file.',
        'This file may expose interfaces used elsewhere.',
        'Compare exports and test affected consumers.',
      )
    }
  }
  return findings
}
