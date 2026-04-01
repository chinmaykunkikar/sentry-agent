import type { ScoredIssue } from '../triage/scorer.ts'
import { recordProcessed } from '../state/db.ts'
import { prepareRepo, createBranch, hasChanges } from './repo-manager.ts'
import { runClaudeFix } from './claude-runner.ts'
import { createPR } from './pr-creator.ts'
import { notifySlack } from '../notify/slack.ts'

interface FixResult {
  readonly issueId: string
  readonly status: string
  readonly prUrl?: string
  readonly costUsd: number
}

export async function processIssue(
  projectKey: string,
  scored: ScoredIssue,
): Promise<FixResult> {
  const { issue, score } = scored

  console.log(
    `[${issue.shortId}] Processing: "${issue.title}" (score: ${score.toFixed(2)})`,
  )

  try {
    const repoDir = await prepareRepo(projectKey)
    const branch = await createBranch(repoDir, issue.shortId)

    console.log(`[${issue.shortId}] Created branch: ${branch}`)

    const claudeResult = await runClaudeFix(repoDir, issue)

    if (!claudeResult.success) {
      console.log(`[${issue.shortId}] Claude fix failed: ${claudeResult.output}`)
      recordProcessed({
        sentryIssueId: issue.id,
        sentryProject: issue.project.slug,
        title: issue.title,
        score,
        status: 'fix_failed',
        branch,
        claudeCostUsd: claudeResult.costUsd,
        errorType: issue.metadata.type,
        eventCount: parseInt(issue.count, 10),
        userCount: issue.userCount,
      })
      return { issueId: issue.id, status: 'fix_failed', costUsd: claudeResult.costUsd }
    }

    const changed = await hasChanges(repoDir)
    if (!changed) {
      console.log(`[${issue.shortId}] No code changes produced`)
      recordProcessed({
        sentryIssueId: issue.id,
        sentryProject: issue.project.slug,
        title: issue.title,
        score,
        status: 'fix_failed',
        branch,
        claudeCostUsd: claudeResult.costUsd,
        errorType: issue.metadata.type,
        eventCount: parseInt(issue.count, 10),
        userCount: issue.userCount,
      })
      return { issueId: issue.id, status: 'no_changes', costUsd: claudeResult.costUsd }
    }

    const prUrl = await createPR(repoDir, branch, issue)
    console.log(`[${issue.shortId}] PR created: ${prUrl}`)

    recordProcessed({
      sentryIssueId: issue.id,
      sentryProject: issue.project.slug,
      title: issue.title,
      score,
      status: 'pr_created',
      prUrl,
      branch,
      claudeCostUsd: claudeResult.costUsd,
      errorType: issue.metadata.type,
      eventCount: parseInt(issue.count, 10),
      userCount: issue.userCount,
    })

    await notifySlack(issue, prUrl, score)

    return { issueId: issue.id, status: 'pr_created', prUrl, costUsd: claudeResult.costUsd }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`[${issue.shortId}] Orchestrator error: ${message}`)

    recordProcessed({
      sentryIssueId: issue.id,
      sentryProject: issue.project.slug,
      title: issue.title,
      score,
      status: 'fix_failed',
      errorType: issue.metadata.type,
      eventCount: parseInt(issue.count, 10),
      userCount: issue.userCount,
    })

    return { issueId: issue.id, status: 'error', costUsd: 0 }
  }
}
