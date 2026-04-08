import type { SentryIssue } from '../sentry/types.ts'
import { config } from '../config.ts'
import { isProcessed } from '../state/db.ts'

const SKIP_LEVELS = new Set(['info', 'warning'])

const AUTH_ERROR_PATTERNS = [
  /\b401\b/,
  /\b403\b/,
  /unauthorized/i,
  /forbidden/i,
]

function isAuthError(issue: SentryIssue): boolean {
  const text = `${issue.title} ${issue.metadata.value ?? ''}`
  return AUTH_ERROR_PATTERNS.some((pattern) => pattern.test(text))
}

export function filterIssues(
  issues: readonly SentryIssue[],
): readonly SentryIssue[] {
  return issues.filter((issue) => {
    if (!config.ignoreDb && isProcessed(issue.id)) return false
    if (issue.status === 'ignored' || issue.status === 'muted') return false
    if (SKIP_LEVELS.has(issue.level)) return false
    if (isAuthError(issue)) return false
    return true
  })
}
