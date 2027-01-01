import { CONFIG_FILE, ConfigError, loadConfig } from '../config/index.js'
import { fileState } from '../core/files.js'
import type { Check, Finding, Reader } from '../core/types.js'
import { revisionSnapshot } from '../git/index.js'

export function selectPolicy(
  root: string,
  files: string[],
  read: Reader,
  staged: boolean,
  hash?: string,
  trusted = false,
) {
  const base = hash ? revisionSnapshot(root, hash) : undefined
  const findings: Finding[] = []
  const check: Check = {
    id: 'policy',
    status: 'skipped',
    detail: 'No baseline policy. Local settings only.',
  }
  if (base?.files.has(CONFIG_FILE)) {
    const source = base.read(CONFIG_FILE)
    if (source === undefined)
      throw new Error(
        'Policy comparison unavailable. Expected a readable regular file at the base revision.',
      )
    const config = loadConfig(source, true)
    const label = (trusted ? 'Trusted revision ' : 'Local comparison only · ') + hash?.slice(0, 12)
    const changed =
      (staged && !files.includes(CONFIG_FILE)) ||
      read(CONFIG_FILE)?.replaceAll('\r\n', '\n') !== source.replaceAll('\r\n', '\n')
    check.status = changed ? 'findings' : 'passed'
    check.detail = changed
      ? label + ' · applying the baseline policy until the proposed changes are approved.'
      : label
    if (changed)
      findings.push({
        path: CONFIG_FILE,
        rule: 'policy.changed',
        severity: 'error',
        confidence: 'confirmed',
        evidence:
          label + ' has a different policy. Its rules and severity threshold are still active.',
        explanation:
          'The proposed policy changed, disappeared or became unreadable. It cannot approve this change.',
        suggestion:
          'Restore the file or request a separate policy review from maintainers before updating the trusted revision.',
      })
    return { initialized: true, config, findings, check, baseline: base.read }
  }
  if (trusted)
    throw new Error(
      'Trusted policy comparison unavailable. The base commit has no ' + CONFIG_FILE + '.',
    )
  let initialized
  try {
    initialized = staged ? files.includes(CONFIG_FILE) : fileState(root, CONFIG_FILE) === 'file'
  } catch {
    throw new ConfigError(
      'Cannot read ' + CONFIG_FILE + '. Check permissions and remove unsafe links.',
    )
  }
  const config = loadConfig(initialized ? read(CONFIG_FILE) : undefined, initialized)
  return { initialized, config, findings, check, baseline: undefined }
}
