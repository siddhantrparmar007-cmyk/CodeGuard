import { z } from 'zod'

export function isManifest(path: string) {
  return /(^|\/)(?:package\.json|pyproject\.toml|requirements\.txt|setup\.py|Pipfile|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(?:\.kts)?|Gemfile|composer\.json|CMakeLists\.txt|Makefile|Package\.swift|pubspec\.yaml|[^/]+\.(?:csproj|sln))$/i.test(
    path,
  )
}

const names = z.record(z.string(), z.string()).default({}).transform(Object.keys)
const manifest = z.object({
  description: z.string().optional().catch(undefined),
  packageManager: z.string().optional().catch(undefined),
  scripts: names.catch([]),
  dependencies: names,
  devDependencies: names,
  peerDependencies: names,
  optionalDependencies: names,
})

// Keep only keys for scripts and dependencies. Values may contain commands or credentials.
export function parseManifest(text: string | undefined) {
  if (!text) return undefined
  try {
    const pkg = manifest.safeParse(JSON.parse(text)).data
    if (pkg)
      return {
        description: pkg.description,
        packageManager: pkg.packageManager,
        scriptNames: pkg.scripts,
        dependencyNames: new Set([
          ...pkg.dependencies,
          ...pkg.devDependencies,
          ...pkg.peerDependencies,
          ...pkg.optionalDependencies,
        ]),
      }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
  }
  return undefined
}
