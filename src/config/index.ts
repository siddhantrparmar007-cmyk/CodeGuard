import { z } from 'zod'
import { relativePath } from '../core/files.js'

export const CONFIG_FILE = 'codeguard.config.json'
export class ConfigError extends Error {}
const name = z.string().regex(/^[\w-][\w.-]{0,63}$/)
const path = z
  .string()
  .min(1)
  .max(256)
  .refine(relativePath, 'Use a repository-relative path with forward slashes')
const pattern = path.refine(
  (v) => !/[[\]{}()!]/.test(v) && v.split('*').length <= 17,
  'Use only simple * ** and ? globs',
)
export const patterns = z.array(pattern).min(1).max(100)
const description = z.string().trim().min(1).max(200)
const layer = z.strictObject({
  name,
  patterns,
  owner: description.optional(),
  responsibility: description.optional(),
  protected: z.boolean().default(false),
  publicFiles: patterns.optional(),
  allowImportsFrom: z.array(name).max(100).optional(),
  forbidImportsFrom: z.array(name).max(100).default([]),
})
const contract = z.strictObject({
  path: path.refine(
    (file) => !/[*?]/.test(file) && /\.[cm]?[jt]sx?$/i.test(file),
    'Expected a JS/TS file',
  ),
  exports: z
    .array(z.string().regex(/^[\w$]+$/))
    .min(1)
    .max(100),
})
const alias = path.refine(
  (v) => /^[^*?]+\*?$/.test(v),
  'Use an exact path or one trailing wildcard',
)
const relation = z.strictObject({ from: path, to: path, reason: z.string().trim().min(1).max(300) })
const architecture = z
  .strictObject({
    layers: z.array(layer).max(100).default([]),
    contracts: z.array(contract).max(100).default([]),
    links: z.array(relation).max(1000).default([]),
    aliases: z.record(alias, alias).default({}),
    exceptions: z.array(relation).max(500).default([]),
  })
  .superRefine(({ layers, aliases }, ctx) => {
    const names = new Set(layers.map((l) => l.name))
    if (names.size !== layers.length)
      ctx.addIssue({ code: 'custom', path: ['layers'], message: 'Layer names must be unique' })
    layers.forEach((l, i) => {
      for (const key of ['forbidImportsFrom', 'allowImportsFrom'] as const) {
        l[key]?.forEach((target, j) => {
          if (!names.has(target))
            ctx.addIssue({
              code: 'custom',
              path: ['layers', i, key, j],
              message: 'Unknown target layer',
            })
        })
      }
    })
    for (const [key, value] of Object.entries(aliases)) {
      if (key.endsWith('*') !== value.endsWith('*'))
        ctx.addIssue({
          code: 'custom',
          path: ['aliases', key],
          message: 'Alias wildcards must match',
        })
    }
  })
const command = z.strictObject({
  id: name,
  executable: path,
  args: z
    .array(
      z
        .string()
        .max(4096)
        .regex(/^[^\0]*$/),
    )
    .max(128)
    .default([]),
  timeoutMs: z.number().int().min(1).max(600000).default(60000),
})
export const agents = ['codex', 'claude', 'gemini', 'cursor', 'copilot'] as const
export const agentSchema = z.enum(agents)
export type Agent = z.infer<typeof agentSchema>
const schema = z.strictObject({
  version: z.literal(1),
  root: z.literal('.').default('.'),
  include: patterns.default(['**/*']),
  mapOnly: z.array(pattern).max(100).default([]),
  exclude: z
    .array(pattern)
    .max(100)
    .default([
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/out/**',
      '**/.next/**',
      '**/vendor/**',
      '**/__pycache__/**',
      '**/venv/**',
      '**/target/**',
      '**/obj/**',
    ]),
  architecture: architecture.prefault({}),
  guidance: z
    .strictObject({
      conventions: z.array(description).max(12).default([]),
      verification: z.array(description).max(12).default([]),
    })
    .prefault({}),
  checks: z
    .strictObject({
      boundaries: z.boolean().default(true),
      resolution: z.boolean().default(true),
      duplication: z.boolean().default(true),
      cycles: z.boolean().default(true),
      maxComplexity: z.number().int().min(0).max(1000).default(15),
      unusedExports: z.boolean().default(false),
      documentation: z.boolean().default(true),
    })
    .prefault({}),
  commands: z
    .array(command)
    .max(20)
    .default([])
    .refine(
      (list) => new Set(list.map((c) => c.id)).size === list.length,
      'Command IDs must be unique',
    ),
  security: z
    .strictObject({ npmAudit: z.boolean().default(false), gitleaks: z.boolean().default(false) })
    .prefault({}),
  report: z
    .strictObject({
      failOn: z.enum(['error', 'warning', 'info']).default('error'),
      format: z.enum(['text', 'json']).default('text'),
    })
    .prefault({}),
  agents: z.array(agentSchema).max(5).default(['codex']),
})

export type Config = z.infer<typeof schema>

export function parseConfig(input: unknown): Config {
  const result = schema.safeParse(input)
  if (!result.success) {
    const issues = result.error.issues.slice(0, 8).map((issue) => {
      const field = issue.path.join('.') || 'root'
      const detail =
        issue.code === 'unrecognized_keys'
          ? 'Unknown field ' + issue.keys.slice(0, 3).join(', ')
          : issue.message
      return field + ' — ' + detail
    })
    throw new ConfigError(CONFIG_FILE + ' ' + issues.join(' | '))
  }
  return result.data
}

export function loadConfig(source: string | undefined, exists: boolean): Config {
  if (!exists) return parseConfig({ version: 1 })
  if (source === undefined)
    throw new ConfigError(CONFIG_FILE + ' must be a regular UTF-8 file under 1 MiB.')
  let data: unknown
  try {
    data = JSON.parse(source)
  } catch {
    throw new ConfigError(CONFIG_FILE + ' contains invalid JSON.')
  }
  return parseConfig(data)
}
