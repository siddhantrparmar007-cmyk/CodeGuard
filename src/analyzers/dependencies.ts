import type { Reader } from '../core/types.js'

export type Dependency =
  | { line: number; target: string }
  | { line: number; issue: 'unresolved' | 'unsupported' | 'outside' }

export interface Inventory {
  files: ReadonlySet<string>
  read: Reader
  byDirectory: ReadonlyMap<string, readonly string[]>
}
