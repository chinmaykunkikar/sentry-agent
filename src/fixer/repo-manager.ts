import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'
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

export async function prepareRepo(projectKey: string): Promise<string> {
  const project = config.projects[projectKey]
  if (!project) {
    throw new Error(`Unknown project: ${projectKey}`)
  }

  const repoDir = path.join(config.reposDir, project.local)

  if (!existsSync(repoDir)) {
    await run('gh', ['repo', 'clone', project.github, repoDir])
  } else {
    await run('git', ['reset', '--hard'], repoDir)
    await run('git', ['checkout', 'master'], repoDir)
    await run('git', ['pull', '--ff-only'], repoDir)
  }

  return repoDir
}

export async function createBranch(
  repoDir: string,
  issueShortId: string,
): Promise<string> {
  const branch = `fix/sentry-${issueShortId}`
  try {
    await run('git', ['branch', '-D', branch], repoDir)
  } catch {
    // branch doesn't exist, that's fine
  }
  await run('git', ['checkout', '-b', branch], repoDir)
  return branch
}

export async function hasChanges(repoDir: string): Promise<boolean> {
  const diff = await run('git', ['diff', '--stat'], repoDir)
  return diff.length > 0
}
