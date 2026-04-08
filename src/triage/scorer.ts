import type { SentryIssue } from '../sentry/types.ts'

export interface ScoredIssue {
  readonly issue: SentryIssue
  readonly score: number
}

const SYSTEMIC_PATTERNS = [
  /\b50[0-4]\b/,
  /ECONNREFUSED/i,
  /network.error/i,
  /timeout/i,
  /fetch.failed/i,
  /undefined.*path/i,
]

function isSystemicError(issue: SentryIssue): boolean {
  const text = `${issue.title} ${issue.metadata.value ?? ''}`
  return SYSTEMIC_PATTERNS.some((pattern) => pattern.test(text))
}

export function scoreIssue(issue: SentryIssue): number {
  const eventCount = parseInt(issue.count, 10) || 0

  const eventScore = Math.min(eventCount / 100, 1) * 0.25
  const userScore = Math.min(issue.userCount / 20, 1) * 0.25

  const recencyHours =
    (Date.now() - new Date(issue.lastSeen).getTime()) / 3_600_000
  const recencyScore = Math.max(0, 1 - recencyHours / 48) * 0.1

  const regressionScore = issue.isRegression ? 0.3 : 0
  const systemicScore = isSystemicError(issue) ? 0.1 : 0

  return eventScore + userScore + recencyScore + regressionScore + systemicScore
}

export function rankIssues(
  issues: readonly SentryIssue[],
  threshold: number,
  limit: number,
): readonly ScoredIssue[] {
  return issues
    .map((issue) => ({ issue, score: scoreIssue(issue) }))
    .filter((scored) => scored.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}
