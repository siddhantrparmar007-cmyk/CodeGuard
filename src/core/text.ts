// Apply to terminal and JSON string values, including untrusted filenames.
export function redact(value: string): string {
  return value
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\b(?:https?|ssh|git):\/\/\S+/gi, '[link]')
    .replace(
      /\b(?:sk-|gh[pousr]_|github_pat_|AKIA|AIza|xox[baprs]-|npm_)[a-z0-9_-]{8,}/gi,
      '[redacted]',
    )
    .replace(
      /(?:\b(?:bearer|basic)\s+|(?:token|password|passwd|secret|api[_-]?key|access[_-]?key|authorization)\s*["']?\s*[:=]\s*["']?)\S+/gi,
      '[redacted]',
    )
    .replace(/[A-Za-z0-9_+-]{40,}/g, '[redacted]')
}

export function quote(value: string): string {
  return '`' + redact(value).replaceAll('`', "'") + '`'
}

// Context includes only short prose summaries, never code blocks or command values.
export function prose(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const line = value.trim().split(/\r?\n/, 1)[0]
  if (
    !line ||
    /[<>{}=]|https?:|(?:key|token|password|secret|private|credential|bearer|authorization)\b|^\W/iu.test(
      line,
    )
  )
    return
  const safe = redact(line)
  if (safe.length <= 200) return safe
  return safe.slice(0, 199).replace(/\s+\S*$/, '') + '…'
}
