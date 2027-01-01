export interface Finding {
  rule: string
  severity: 'error' | 'warning' | 'info'
  confidence: 'confirmed' | 'potential' | 'informational'
  path: string
  line?: number
  evidence: string
  explanation: string
  suggestion: string
}

export interface Check {
  id: string
  status: 'passed' | 'findings' | 'unavailable' | 'failed' | 'skipped'
  detail?: string
}

export type Reader = (relative: string) => string | undefined

export interface Change {
  path: string
  kind: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked' | 'typechange'
  previousPath?: string
  modeChange?: string
}

export interface Graph {
  implementations?: { path: string; line: number; name: string }[]
  files: string[]
  edges: Array<
    { from: string; to: string } & (
      { line: number; declared?: false } | { declared: true; line?: never }
    )
  >
  findings: Finding[]
}
