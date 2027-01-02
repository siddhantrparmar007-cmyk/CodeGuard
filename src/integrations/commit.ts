import { lstatSync, mkdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileState, readFileSafe } from '../core/files.js'
import {
  commandPath,
  ownership,
  runtimePaths,
  type HookMode,
  type HookResult,
} from './hook-files.js'

const path = '.git/hooks/pre-commit'
function attention(message: string): HookResult {
  return { path, state: 'attention', message }
}

function script(root: string) {
  const { node, cli } = runtimePaths(root)
  return (
    '#!/bin/sh\n# CodeGuard staged review\nexec ' +
    commandPath(node) +
    ' ' +
    commandPath(cli) +
    ' review --staged\n'
  )
}

function inspect(root: string, directory: string, mode: HookMode): HookResult {
  const file = join(directory, 'pre-commit')
  const owner = ownership(root, 'git')
  if (fileState(directory, 'pre-commit') === 'file') {
    const existing = readFileSafe(directory, 'pre-commit')
    if (!existing || !owner.matches(existing))
      return attention('Preserved an existing or edited pre-commit hook.')
    if (mode === 'disable') {
      unlinkSync(file)
      owner.forget()
      return { path, state: 'removed', message: 'Removed local staged review.' }
    }
    if (
      existing !== script(root) ||
      (process.platform !== 'win32' && !(lstatSync(file).mode & 0o100))
    ) {
      return attention(
        'Review the pre-commit path and execute permission. Disable and enable again to repair.',
      )
    }
    return {
      path,
      state: 'configured',
      message: 'Local commits run staged review. Keep a required CI check.',
    }
  }
  if (mode === 'status' || mode === 'disable') {
    if (mode === 'disable' && owner.owned) owner.forget()
    return { path, state: 'missing', message: 'No local staged review hook.' }
  }
  const content = script(root)
  if (mode === 'preview')
    return {
      path,
      state: 'planned',
      message: 'Would check the staged snapshot before each local commit.',
    }
  if (owner.owned) owner.forget()
  mkdirSync(directory, { recursive: true })
  owner.save(content)
  try {
    writeFileSync(file, content, { flag: 'wx', mode: 0o700 })
  } catch (error) {
    owner.forget()
    throw error
  }
  return {
    path,
    state: 'configured',
    message: 'Installed local staged review. Keep a required CI check.',
  }
}

export function manageCommitHook(
  root: string,
  directory: string | undefined,
  mode: HookMode,
): HookResult {
  try {
    if (
      !directory ||
      relative(join(root, '.git', 'hooks'), directory) ||
      relative(realpathSync.native(join(root, '.git')), join(root, '.git')) ||
      lstatSync(directory, { throwIfNoEntry: false })?.isSymbolicLink()
    ) {
      return attention(
        'Requires the default hooks directory in a standalone worktree. Existing Git settings are preserved.',
      )
    }
    return inspect(root, directory, mode)
  } catch {
    return attention(
      'Inspect Git hook permissions and use a trusted installation outside this worktree.',
    )
  }
}
