import { config } from '../config.ts'
import type { ScoredIssue } from '../triage/scorer.ts'
import type { InvestigationPlan } from '../sentry/types.ts'
import { recordProcessed as _recordProcessed } from '../state/db.ts'

function record(...args: Parameters<typeof _recordProcessed>): void {
  if (!config.ignoreDb) {
    _recordProcessed(...args)
  }
}
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ClaudeResult } from './claude-runner.ts'
import { getLatestEvent } from '../sentry/client.ts'
import { createWorktree, removeWorktree, hasChanges } from './repo-manager.ts'
import { runClaudeFix } from './claude-runner.ts'
import { createPR } from './pr-creator.ts'
import { notifySlack } from '../notify/slack.ts'

export interface FixResult {
  readonly issueId: string
  readonly status: string
  readonly primaryPrUrl?: string
  readonly secondaryPrUrl?: string
  readonly costUsd: number
  readonly investigationPlan?: InvestigationPlan
}

async function captureGitDiff(repoDir: string): Promise<string> {
  try {
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const exec = promisify(execFile)
    const { stdout } = await exec('git', ['diff'], { cwd: repoDir, timeout: 10_000 })
    return stdout
  } catch {
    return ''
  }
}

async function writeReport(
  issue: ScoredIssue['issue'],
  score: number,
  claudeResult: ClaudeResult,
  primaryDiff: string,
  secondaryDiff: string,
  status: string,
): Promise<string> {
  const dir = config.reportsDir
  await mkdir(dir, { recursive: true })

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const filename = `${issue.shortId}-${timestamp}.md`
  const filepath = path.join(dir, filename)
  const sentryUrl = `https://sentry.io/organizations/${config.sentryOrg}/issues/${issue.id}/`

  const sections = [
    `# ${issue.shortId}: ${issue.title}`,
    '',
    `**Status:** ${status}`,
    `**Score:** ${score.toFixed(2)}`,
    `**Cost:** $${claudeResult.costUsd.toFixed(2)}`,
    `**Sentry:** ${sentryUrl}`,
    `**Project:** ${issue.project.slug}`,
    `**Events:** ${issue.count} | **Users:** ${issue.userCount}`,
    `**First seen:** ${issue.firstSeen}`,
    `**Last seen:** ${issue.lastSeen}`,
    '',
    '## Investigation Plan',
    '',
    claudeResult.investigationPlan
      ? claudeResult.investigationPlan.rawMarkdown
      : '_Not produced._',
  ]

  if (primaryDiff) {
    sections.push('', '## Primary Repo Changes', '', '```diff', primaryDiff, '```')
  }

  if (secondaryDiff) {
    sections.push('', '## Secondary Repo Changes', '', '```diff', secondaryDiff, '```')
  }

  if (!claudeResult.success) {
    sections.push('', '## Error Output', '', '```', claudeResult.output.slice(0, 2000), '```')
  }

  await writeFile(filepath, sections.join('\n'))
  console.log(`[${issue.shortId}] Report written: ${filepath}`)
  return filepath
}

function logClaudeResult(shortId: string, result: ClaudeResult): void {
  const lines = [
    '',
    `--- [${shortId}] Claude Analysis ---`,
    `  Success: ${result.success}`,
    `  Cost:    $${result.costUsd.toFixed(2)}`,
  ]

  if (result.investigationPlan) {
    lines.push(
      '',
      '  Investigation Plan:',
      ...result.investigationPlan.rawMarkdown
        .split('\n')
        .map((l) => `    ${l}`),
    )
  } else {
    lines.push('  Investigation Plan: not produced')
  }

  if (!result.success) {
    const preview = result.output.slice(0, 500)
    lines.push('', `  Output: ${preview}`)
  }

  lines.push('------')
  console.log(lines.join('\n'))
}

export async function processIssue(
  projectKey: string,
  scored: ScoredIssue,
): Promise<FixResult> {
  const { issue, score } = scored
  const secondaryProjectKey = config.projects[projectKey].relatedProject

  const sentryUrl = `https://sentry.io/organizations/${config.sentryOrg}/issues/${issue.id}/`
  console.log([
    '',
    `--- [${issue.shortId}] Issue Brief ---`,
    `  Title:    ${issue.title}`,
    `  Type:     ${issue.metadata.type ?? 'unknown'}`,
    `  Value:    ${issue.metadata.value ?? 'unknown'}`,
    `  File:     ${issue.metadata.filename ?? 'unknown'}`,
    `  Function: ${issue.metadata.function ?? 'unknown'}`,
    `  Project:  ${issue.project.slug} (${projectKey})`,
    `  Events:   ${issue.count} | Users: ${issue.userCount}`,
    `  Score:    ${score.toFixed(2)}`,
    `  Sentry:   ${sentryUrl}`,
    `  First:    ${issue.firstSeen}`,
    `  Last:     ${issue.lastSeen}`,
    `  Level:    ${issue.level}${issue.isRegression ? ' [REGRESSION]' : ''}`,
    `------`,
  ].join('\n'))

  let primaryWorktreePath = ''
  let secondaryWorktreePath = ''

  try {
    const primary = await createWorktree(projectKey, issue.shortId)
    primaryWorktreePath = primary.worktreePath
    const primaryBranch = primary.branch

    const secondary = await createWorktree(secondaryProjectKey, issue.shortId)
    secondaryWorktreePath = secondary.worktreePath
    const secondaryBranch = secondary.branch

    console.log(`[${issue.shortId}] Worktrees created: ${primaryBranch}`)

    let eventData = ''
    try {
      const event = await getLatestEvent(issue.id)
      eventData = JSON.stringify(event, null, 2)
      console.log(`[${issue.shortId}] Fetched latest event (${eventData.length} chars)`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.log(`[${issue.shortId}] Could not fetch event: ${msg}`)
    }

    const claudeResult = await runClaudeFix(
      primaryWorktreePath,
      secondaryWorktreePath,
      issue,
      secondaryProjectKey,
      eventData,
    )

    logClaudeResult(issue.shortId, claudeResult)

    const primaryDiff = await captureGitDiff(primaryWorktreePath)
    const secondaryDiff = await captureGitDiff(secondaryWorktreePath)

    if (!claudeResult.success) {
      console.log(`[${issue.shortId}] Claude fix failed`)
      await writeReport(issue, score, claudeResult, primaryDiff, secondaryDiff, 'fix_failed')
      record({
        sentryIssueId: issue.id,
        sentryProject: issue.project.slug,
        title: issue.title,
        score,
        status: 'fix_failed',
        branch: primaryBranch,
        claudeCostUsd: claudeResult.costUsd,
        errorType: issue.metadata.type,
        eventCount: parseInt(issue.count, 10),
        userCount: issue.userCount,
        investigationPlan: claudeResult.investigationPlan?.rawMarkdown,
      })
      return {
        issueId: issue.id,
        status: 'fix_failed',
        costUsd: claudeResult.costUsd,
        investigationPlan: claudeResult.investigationPlan,
      }
    }

    const primaryChanged = await hasChanges(primaryWorktreePath)
    const secondaryChanged = await hasChanges(secondaryWorktreePath)

    if (!primaryChanged && !secondaryChanged) {
      console.log(`[${issue.shortId}] No code changes produced`)
      await writeReport(issue, score, claudeResult, '', '', 'no_changes')
      record({
        sentryIssueId: issue.id,
        sentryProject: issue.project.slug,
        title: issue.title,
        score,
        status: 'fix_failed',
        branch: primaryBranch,
        claudeCostUsd: claudeResult.costUsd,
        errorType: issue.metadata.type,
        eventCount: parseInt(issue.count, 10),
        userCount: issue.userCount,
        investigationPlan: claudeResult.investigationPlan?.rawMarkdown,
      })
      return {
        issueId: issue.id,
        status: 'no_changes',
        costUsd: claudeResult.costUsd,
        investigationPlan: claudeResult.investigationPlan,
      }
    }

    const isCrossRepo = primaryChanged && secondaryChanged
    let primaryPrUrl: string | undefined
    let secondaryPrUrl: string | undefined

    const status = config.dryRun ? 'dry_run' : 'pr_created'
    await writeReport(issue, score, claudeResult, primaryDiff, secondaryDiff, status)

    if (config.dryRun) {
      console.log(`[${issue.shortId}] DRY RUN: skipping PR creation and Slack`)
      console.log(`[${issue.shortId}]   primary changed: ${primaryChanged}`)
      console.log(`[${issue.shortId}]   secondary changed: ${secondaryChanged}`)
      if (primaryWorktreePath) {
        console.log(`[${issue.shortId}]   primary worktree: ${primaryWorktreePath}`)
      }
      if (secondaryWorktreePath && secondaryChanged) {
        console.log(`[${issue.shortId}]   secondary worktree: ${secondaryWorktreePath}`)
      }
    } else {
      if (secondaryChanged) {
        secondaryPrUrl = await createPR(
          secondaryWorktreePath,
          secondaryBranch,
          issue,
          secondaryProjectKey,
          claudeResult.investigationPlan,
        )
        console.log(`[${issue.shortId}] Secondary PR created: ${secondaryPrUrl}`)
      }

      if (primaryChanged) {
        primaryPrUrl = await createPR(
          primaryWorktreePath,
          primaryBranch,
          issue,
          projectKey,
          claudeResult.investigationPlan,
          secondaryPrUrl,
        )
        console.log(`[${issue.shortId}] Primary PR created: ${primaryPrUrl}`)
      }

      await notifySlack(issue, primaryPrUrl ?? secondaryPrUrl ?? '', score, secondaryPrUrl)
    }

    record({
      sentryIssueId: issue.id,
      sentryProject: issue.project.slug,
      title: issue.title,
      score,
      status,
      prUrl: primaryPrUrl ?? secondaryPrUrl,
      branch: primaryBranch,
      claudeCostUsd: claudeResult.costUsd,
      errorType: issue.metadata.type,
      eventCount: parseInt(issue.count, 10),
      userCount: issue.userCount,
      investigationPlan: claudeResult.investigationPlan?.rawMarkdown,
      secondaryPrUrl,
      isCrossRepo,
    })

    return {
      issueId: issue.id,
      status: 'pr_created',
      primaryPrUrl,
      secondaryPrUrl,
      costUsd: claudeResult.costUsd,
      investigationPlan: claudeResult.investigationPlan,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`[${issue.shortId}] Orchestrator error: ${message}`)

    record({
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
  } finally {
    if (!config.dryRun) {
      try {
        if (primaryWorktreePath) {
          await removeWorktree(projectKey, issue.shortId)
        }
      } catch {
        // cleanup failure is non-fatal
      }
      try {
        if (secondaryWorktreePath) {
          await removeWorktree(secondaryProjectKey, issue.shortId)
        }
      } catch {
        // cleanup failure is non-fatal
      }
    }
  }
}
