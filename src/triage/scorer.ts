import type { SentryIssue } from '../sentry/types.ts'

export interface ScoredIssue {
  readonly issue: SentryIssue
  readonly score: number
}

export function scoreIssue(issue: SentryIssue): number {
  const eventCount = parseInt(issue.count, 10) || 0

  const eventScore = Math.min(eventCount / 100, 1) * 0.3
  const userScore = Math.min(issue.userCount / 20, 1) * 0.3

  const recencyHours =
    (Date.now() - new Date(issue.lastSeen).getTime()) / 3_600_000
  const recencyScore = Math.max(0, 1 - recencyHours / 48) * 0.2

  const regressionScore = issue.isRegression ? 0.2 : 0

  return eventScore + userScore + recencyScore + regressionScore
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
