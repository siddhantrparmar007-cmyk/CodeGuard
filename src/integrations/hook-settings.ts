import ts from 'typescript'
import type { Addition } from './hook-files.js'

type Settings = { versioned: boolean; hooks: Record<string, unknown[]> }
function unsupported(): never {
  throw new Error('Cannot safely merge these hook settings.')
}

function property(object: ts.ObjectLiteralExpression, key: string) {
  const matches = object.properties.filter(
    (p) => ts.isPropertyAssignment(p) && ts.isStringLiteral(p.name) && p.name.text === key,
  )
  if (matches.length > 1) unsupported()
  const match = matches[0]
  return match && ts.isPropertyAssignment(match) ? match.initializer : undefined
}

function append(
  object: ts.ObjectLiteralExpression,
  values: Record<string, unknown>,
  edits: Addition[],
) {
  if (Object.keys(values).length === 0) return
  const value = (object.properties.length ? ',' : '') + JSON.stringify(values).slice(1, -1)
  edits.push({ at: object.end - 1, value })
}

// Insert inside the original JSON. Preserve spelling, field order, whitespace and
// large integers in settings we don't own. The undo record needs no user data.
export function addSettings(original: string | undefined, { versioned, hooks }: Settings) {
  const version = versioned ? { version: 1 } : {}
  const edits: Addition[] = []
  if (original === undefined) {
    return { body: JSON.stringify({ ...version, hooks }, null, 2) + '\n', edits }
  }
  const settings = JSON.parse(original)
  if (settings?.disableAllHooks || settings?.hooksConfig?.enabled === false) unsupported()
  if (versioned && settings?.version !== 1) unsupported()
  if (
    JSON.stringify(settings?.hooks ?? {}).includes('codeguard') ||
    JSON.stringify(settings?.hooks ?? {}).includes('hook --agents')
  )
    unsupported()
  const root = ts.parseJsonText('settings.json', original).statements[0]?.expression
  if (!root || !ts.isObjectLiteralExpression(root)) unsupported()
  const existing = property(root, 'hooks')
  if (!existing) append(root, { hooks }, edits)
  else {
    if (!ts.isObjectLiteralExpression(existing)) unsupported()
    const extra: Record<string, unknown> = {}
    for (const [key, list] of Object.entries(hooks)) {
      const event = property(existing, key)
      if (!event) extra[key] = list
      else {
        if (!ts.isArrayLiteralExpression(event)) unsupported()
        edits.push({
          at: event.end - 1,
          value: (event.elements.length ? ',' : '') + JSON.stringify(list[0]),
        })
      }
    }
    append(existing, extra, edits)
  }
  let body = original
  edits.sort((a, b) => a.at - b.at)
  for (const { at, value } of [...edits].reverse())
    body = body.slice(0, at) + value + body.slice(at)
  JSON.parse(body)
  return { body, edits }
}
