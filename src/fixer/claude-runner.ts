import { spawn } from 'node:child_process'
import { config } from '../config.ts'
import type { SentryIssue, InvestigationPlan } from '../sentry/types.ts'

interface SpawnResult {
  readonly allText: string
  readonly costUsd: number
  readonly isError: boolean
}

function spawnClaude(
  args: readonly string[],
  cwd: string,
  stdinData: string,
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args as string[], {
      cwd,
      env: { ...process.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    const chunks: Buffer[] = []
    let stderr = ''

    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString() })

    child.on('error', (err) => reject(err))

    child.on('close', async (code) => {
      const stdout = Buffer.concat(chunks).toString()
      if (code !== 0) {
        reject(new Error(`claude exited with code ${code}: ${stderr || stdout}`))
        return
      }

      const textParts: string[] = []
      let costUsd = 0
      let isError = false

      for (const line of stdout.split('\n')) {
        if (!line.trim()) continue
        try {
          const event = JSON.parse(line)
          if (event.type === 'assistant' && event.message?.content) {
            for (const block of event.message.content) {
              if (block.type === 'text') {
                textParts.push(block.text)
              }
            }
          }
          if (event.type === 'result') {
            costUsd = event.total_cost_usd ?? 0
            isError = event.is_error ?? false
            if (event.result) {
              textParts.push(event.result)
            }
          }
        } catch {
          // skip non-JSON lines
        }
      }

      resolve({ allText: textParts.join('\n'), costUsd, isError })
    })

    child.stdin.write(stdinData)
    child.stdin.end()

    setTimeout(() => {
      child.kill('SIGTERM')
      reject(new Error(`Claude CLI timed out after ${config.claudeTimeoutMs / 1000}s`))
    }, config.claudeTimeoutMs)
  })
}

const PLAN_START = '<!-- INVESTIGATION_PLAN_START -->'
const PLAN_END = '<!-- INVESTIGATION_PLAN_END -->'

const TIMEOUT_PATTERNS = [
  /timeout/i,
  /timed?\s*out/i,
  /ETIMEDOUT/i,
  /ECONNABORTED/i,
  /\b504\b/,
  /gateway.timeout/i,
]

function isTimeoutIssue(issue: SentryIssue): boolean {
  const text = `${issue.title} ${issue.metadata.value ?? ''}`
  return TIMEOUT_PATTERNS.some((p) => p.test(text))
}

export interface ClaudeResult {
  readonly success: boolean
  readonly costUsd: number
  readonly output: string
  readonly investigationPlan?: InvestigationPlan
}

function buildPrompt(
  issue: SentryIssue,
  secondaryWorktreeDir: string,
  secondaryProjectKey: string,
  eventData?: string,
): string {
  const sentryUrl = `https://sentry.io/organizations/${config.sentryOrg}/issues/${issue.id}/`

  return [
    'Fix the following Sentry error.',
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
    ...(eventData ? [
      '',
      '--- SENTRY EVENT DATA (latest event, pre-fetched) ---',
      '',
      eventData,
      '',
      '--- END SENTRY EVENT DATA ---',
    ] : []),
    '',
    '--- PHASE 1: INVESTIGATION (do NOT modify any code yet) ---',
    '',
    '1. Analyze the stack trace and breadcrumbs from the event data above',
    '2. Read the failing code at the line from the stack trace',
    '3. Investigate the root cause, not just the immediate error site',
    `4. If this error involves malformed input, undefined paths, missing headers, or unexpected request formats, investigate the related repository at: ${secondaryWorktreeDir} (project: ${secondaryProjectKey}). Search for the code that constructs or consumes this request.`,
    ...(isTimeoutIssue(issue) ? [
      '',
      'TIMEOUT INVESTIGATION: This error involves a timeout. Before assuming a code fix is needed:',
      '- Use Datadog MCP tools (search_datadog_spans, get_datadog_trace) to find traces for the affected endpoint/service around the time of the error',
      '- Check if the latency is from Datadog APM instrumentation overhead, slow database queries, or slow downstream services',
      '- Use search_datadog_logs to find related error logs',
      '- If the root cause is infrastructure/instrumentation (not application code), state that in your investigation plan and do NOT make code changes',
    ] : []),
    '5. Do NOT apply any fix yet. First, output your investigation plan inside these exact markers:',
    '',
    PLAN_START,
    '## Observed Symptom',
    '(What the Sentry error shows)',
    '',
    '## Suspected Root Cause',
    '(The actual source of the problem, potentially in another repo)',
    '',
    '## Affected Repos',
    '(Which repositories need changes)',
    '',
    '## Prevention Strategy',
    '(How the proposed changes will prevent this permanently)',
    PLAN_END,
    '',
    '--- PHASE 2: FIX (after completing investigation above) ---',
    '',
    '1. Apply a minimal fix that addresses the root cause identified in your investigation',
    '2. One comprehensive fix spanning multiple files is preferred over multiple shallow fixes',
    `3. You may edit files in both this repo and the secondary repo at ${secondaryWorktreeDir} if the root cause spans both`,
    '4. Do not refactor surrounding code',
    '5. Run any available linters or type checks after fixing',
  ].join('\n')
}

function extractSection(text: string, header: string): string {
  const pattern = new RegExp(
    `## ${header}\\s*\\n([\\s\\S]*?)(?=\\n## |$)`,
  )
  const match = pattern.exec(text)
  if (!match) return ''
  return match[1].trim()
}

export function parseInvestigationPlan(
  output: string,
): InvestigationPlan | undefined {
  const startIdx = output.indexOf(PLAN_START)
  const endIdx = output.indexOf(PLAN_END)

  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return undefined
  }

  const rawMarkdown = output.slice(startIdx + PLAN_START.length, endIdx).trim()

  const affectedReposRaw = extractSection(rawMarkdown, 'Affected Repos')
  const affectedRepos = affectedReposRaw
    .split('\n')
    .map((line) => line.replace(/^[-*]\s*/, '').trim())
    .filter((line) => line.length > 0)

  return {
    observedSymptom: extractSection(rawMarkdown, 'Observed Symptom'),
    suspectedRootCause: extractSection(rawMarkdown, 'Suspected Root Cause'),
    affectedRepos,
    preventionStrategy: extractSection(rawMarkdown, 'Prevention Strategy'),
    rawMarkdown,
  }
}

export async function runClaudeFix(
  primaryWorktreeDir: string,
  secondaryWorktreeDir: string,
  issue: SentryIssue,
  secondaryProjectKey: string,
  eventData?: string,
): Promise<ClaudeResult> {
  const prompt = buildPrompt(issue, secondaryWorktreeDir, secondaryProjectKey, eventData)

  try {
    const result = await spawnClaude(
      [
        '-p',
        '--dangerously-skip-permissions',
        '--model', config.claudeModel,
        '--max-budget-usd', config.claudeMaxBudget,
        '--verbose',
        '--output-format', 'stream-json',
        '--add-dir', secondaryWorktreeDir,
      ],
      primaryWorktreeDir,
      prompt,
    )

    return {
      success: !result.isError,
      costUsd: result.costUsd,
      output: result.allText,
      investigationPlan: parseInvestigationPlan(result.allText),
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
