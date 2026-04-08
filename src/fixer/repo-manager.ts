import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { config } from '../config.ts'

const execFileAsync = promisify(execFile)

async function run(
  cmd: string,
  args: readonly string[],
  cwd?: string,
): Promise<string> {
  const { stdout } = await execFileAsync(cmd, args as string[], {
    cwd,
    timeout: 60_000,
  })
  return stdout.trim()
}

function getBaseRepoPath(projectKey: string): string {
  const project = config.projects[projectKey]
  if (!project) {
    throw new Error(`Unknown project: ${projectKey}`)
  }
  return path.join(config.reposDir, project.local)
}

export function getWorktreePath(
  projectKey: string,
  issueShortId: string,
): string {
  const project = config.projects[projectKey]
  if (!project) {
    throw new Error(`Unknown project: ${projectKey}`)
  }
  return path.join(config.worktreesDir, project.local, `fix-${issueShortId}`)
}

async function prepareBaseRepo(projectKey: string): Promise<string> {
  const project = config.projects[projectKey]
  if (!project) {
    throw new Error(`Unknown project: ${projectKey}`)
  }

  const repoDir = getBaseRepoPath(projectKey)

  if (!existsSync(repoDir)) {
    await run('gh', ['repo', 'clone', project.github, repoDir])
  } else {
    await run('git', ['checkout', 'master'], repoDir)
    await run('git', ['pull', '--ff-only'], repoDir)
  }

  await run('git', ['worktree', 'prune'], repoDir)

  return repoDir
}

export async function prepareAllBaseRepos(): Promise<void> {
  for (const projectKey of Object.keys(config.projects)) {
    await prepareBaseRepo(projectKey)
  }
}

export async function createWorktree(
  projectKey: string,
  issueShortId: string,
): Promise<{ readonly worktreePath: string; readonly branch: string }> {
  const baseDir = getBaseRepoPath(projectKey)
  const worktreePath = getWorktreePath(projectKey, issueShortId)
  const branch = `fix/sentry-${issueShortId}`

  if (existsSync(worktreePath)) {
    await run('git', ['worktree', 'remove', '--force', worktreePath], baseDir)
  }

  try {
    await run('git', ['branch', '-D', branch], baseDir)
  } catch {
    // branch doesn't exist
  }

  const parentDir = path.dirname(worktreePath)
  if (!existsSync(parentDir)) {
    await mkdir(parentDir, { recursive: true })
  }

  await run('git', ['worktree', 'add', '-b', branch, worktreePath], baseDir)

  return { worktreePath, branch }
}

export async function removeWorktree(
  projectKey: string,
  issueShortId: string,
): Promise<void> {
  const baseDir = getBaseRepoPath(projectKey)
  const worktreePath = getWorktreePath(projectKey, issueShortId)

  try {
    if (existsSync(worktreePath)) {
      await run(
        'git',
        ['worktree', 'remove', '--force', worktreePath],
        baseDir,
      )
    }
  } catch {
    // worktree already gone
  }
}

export async function hasChanges(repoDir: string): Promise<boolean> {
  const diff = await run('git', ['diff', '--stat'], repoDir)
  return diff.length > 0
}
