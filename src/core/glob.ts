// The policy accepts only *, ** and ?. Use the same restricted grammar on every
// runtime, including Node 20, which has no path.matchesGlob. Retry only the most
// recent star instead of turning repository patterns into arbitrary regexes.
function matchesSegment(name: string, pattern: string) {
  if (name.startsWith('.') && !pattern.startsWith('.')) return false
  let part = 0
  let star = -1
  let retry = 0
  for (let offset = 0; offset < name.length;) {
    if (pattern[part] === '*') {
      star = part++
      retry = offset
    } else if (pattern[part] === '?' || pattern[part] === name[offset]) {
      offset++
      part++
    } else if (star !== -1) {
      part = star + 1
      offset = ++retry
    } else return false
  }
  while (pattern[part] === '*') part++
  return part === pattern.length
}

export function matchesGlob(path: string, pattern: string): boolean {
  const names = path.split('/')
  const parts = pattern.split('/')
  let part = 0
  let star = -1
  let retry = 0
  for (let i = 0; i < names.length;) {
    const name = names[i]!
    const next = parts[part]
    if (next === '**') {
      // A trailing slash and globstar must match at least one path component.
      if (part === parts.length - 1) return names.slice(i).every((n) => !n.startsWith('.'))
      star = part++
      retry = i
    } else if (next !== undefined && matchesSegment(name, next)) {
      part++
      i++
    } else if (star !== -1 && !names[retry]!.startsWith('.')) {
      part = star + 1
      i = ++retry
    } else return false
  }
  return part === parts.length
}
