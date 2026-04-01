import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { config } from '../config.ts'
import type { SentryIssue } from '../sentry/types.ts'

const execFileAsync = promisify(execFile)

interface ClaudeResult {
  readonly success: boolean
  readonly costUsd: number
  readonly output: string
}

function buildPrompt(issue: SentryIssue): string {
  const sentryUrl = `https://sentry.io/organizations/${config.sentryOrg}/issues/${issue.id}/`

  return [
    `Fix the following Sentry error. Use the Sentry MCP tools to fetch full error details (stack trace, breadcrumbs, events) for issue ${issue.id}.`,
    '',
    `Sentry Issue: ${sentryUrl}`,
    `Error: ${issue.title}`,
    `Type: ${issue.metadata.type ?? 'unknown'}`,
    `Value: ${issue.metadata.value ?? 'unknown'}`,
    `File: ${issue.metadata.filename ?? 'unknown'}`,
    `Function: ${issue.metadata.function ?? 'unknown'}`,
    `Project: ${issue.project.slug}`,
    `Events: ${issue.count} | Users affected: ${issue.userCount}`,
    '',
    'Instructions:',
    '1. Use get_sentry_resource or get_issue_details to fetch the full stack trace and breadcrumbs',
    '2. Read the failing code at the line from the stack trace',
    '3. Identify the root cause (not just the symptom)',
    '4. Apply a minimal fix that addresses the root cause',
    '5. Do not refactor surrounding code',
    '6. Run any available linters or type checks after fixing',
  ].join('\n')
}

export async function runClaudeFix(
  repoDir: string,
  issue: SentryIssue,
): Promise<ClaudeResult> {
  const prompt = buildPrompt(issue)

  try {
    const { stdout } = await execFileAsync(
      'claude',
      [
        '-p',
        '--dangerously-skip-permissions',
        '--model', config.claudeModel,
        '--max-turns', '30',
        '--output-format', 'json',
        prompt,
      ],
      {
        cwd: repoDir,
        timeout: 300_000,
        env: { ...process.env },
        maxBuffer: 10 * 1024 * 1024,
      },
    )

    const result = JSON.parse(stdout)
    return {
      success: !result.is_error,
      costUsd: result.total_cost_usd ?? 0,
      output: result.result ?? '',
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      success: false,
      costUsd: 0,
      output: `Claude CLI failed: ${message}`,
    }
  }
}
