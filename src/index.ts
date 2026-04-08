import cron from 'node-cron'
import { config } from './config.ts'
import { initDb } from './state/db.ts'
import { listIssues } from './sentry/client.ts'
import { filterIssues } from './triage/filter.ts'
import { rankIssues } from './triage/scorer.ts'
import { processIssue } from './fixer/orchestrator.ts'
import { prepareAllBaseRepos } from './fixer/repo-manager.ts'

async function runAgent(): Promise<void> {
  const startTime = Date.now()
  console.log(`\n[agent] Run started at ${new Date().toISOString()}`)

  await prepareAllBaseRepos()
  console.log('[agent] Base repos prepared and worktrees pruned')

  for (const [projectKey, project] of Object.entries(config.projects)) {
    console.log(`[agent] Processing project: ${projectKey}`)

    try {
      const issues = await listIssues(project.sentryProject)
      console.log(`[agent] Found ${issues.length} unresolved issues`)

      const filtered = filterIssues(issues)
      console.log(`[agent] ${filtered.length} issues after filtering`)

      const ranked = rankIssues(
        filtered,
        config.minScoreThreshold,
        config.maxIssuesPerRun,
      )
      console.log(`[agent] ${ranked.length} issues above threshold`)

      for (const scored of ranked) {
        await processIssue(projectKey, scored)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`[agent] Error processing ${projectKey}: ${message}`)
    }
  }

  const duration = ((Date.now() - startTime) / 1000).toFixed(1)
  console.log(`[agent] Run completed in ${duration}s`)
}

async function main(): Promise<void> {
  console.log('[agent] Sentry Agent starting...')
  if (config.dryRun) {
    console.log('[agent] DRY RUN mode: PRs and Slack notifications will be skipped')
  }
  console.log(`[agent] Schedule: ${config.schedule}`)
  console.log(
    `[agent] Projects: ${Object.keys(config.projects).join(', ')}`,
  )

  if (!config.ignoreDb) {
    initDb()
  }

  await runAgent()

  if (process.env.ONCE === 'true') {
    console.log('[agent] ONCE mode, exiting.')
    process.exit(0)
  }

  const task = cron.schedule(config.schedule, () => {
    runAgent().catch((error) => {
      console.error('[agent] Scheduled run failed:', error)
    })
  })

  console.log(`[agent] Scheduled. Waiting for next run...`)

  process.on('SIGINT', async () => {
    console.log('\n[agent] Shutting down...')
    task.stop()
    process.exit(0)
  })
}

main().catch((error) => {
  console.error('[agent] Fatal error:', error)
  process.exit(1)
})
