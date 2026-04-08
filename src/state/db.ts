import Database from 'better-sqlite3'
import { config } from '../config.ts'

let db: Database.Database

export function initDb(): void {
  db = new Database(config.dbPath)
  db.pragma('journal_mode = WAL')

  db.exec(`
    CREATE TABLE IF NOT EXISTS processed_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sentry_issue_id TEXT UNIQUE NOT NULL,
      sentry_project TEXT NOT NULL,
      title TEXT,
      score REAL,
      status TEXT NOT NULL,
      pr_url TEXT,
      branch TEXT,
      claude_cost_usd REAL,
      error_type TEXT,
      event_count INTEGER,
      user_count INTEGER,
      investigation_plan TEXT,
      secondary_pr_url TEXT,
      is_cross_repo INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `)

  const addColumn = (name: string, type: string) => {
    try {
      db.exec(`ALTER TABLE processed_issues ADD COLUMN ${name} ${type}`)
    } catch {
      // column already exists
    }
  }
  addColumn('investigation_plan', 'TEXT')
  addColumn('secondary_pr_url', 'TEXT')
  addColumn('is_cross_repo', 'INTEGER DEFAULT 0')
}

export function isProcessed(sentryIssueId: string): boolean {
  const row = db
    .prepare('SELECT status FROM processed_issues WHERE sentry_issue_id = ?')
    .get(sentryIssueId) as { status: string } | undefined

  if (!row) return false
  return row.status === 'pr_created' || row.status === 'skipped_unfixable'
}

interface RecordInput {
  readonly sentryIssueId: string
  readonly sentryProject: string
  readonly title: string
  readonly score: number
  readonly status: string
  readonly prUrl?: string
  readonly branch?: string
  readonly claudeCostUsd?: number
  readonly errorType?: string
  readonly eventCount?: number
  readonly userCount?: number
  readonly investigationPlan?: string
  readonly secondaryPrUrl?: string
  readonly isCrossRepo?: boolean
}

export function recordProcessed(input: RecordInput): void {
  db.prepare(`
    INSERT INTO processed_issues (
      sentry_issue_id, sentry_project, title, score, status,
      pr_url, branch, claude_cost_usd, error_type, event_count, user_count,
      investigation_plan, secondary_pr_url, is_cross_repo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sentry_issue_id) DO UPDATE SET
      status = excluded.status,
      pr_url = excluded.pr_url,
      branch = excluded.branch,
      claude_cost_usd = excluded.claude_cost_usd,
      investigation_plan = excluded.investigation_plan,
      secondary_pr_url = excluded.secondary_pr_url,
      is_cross_repo = excluded.is_cross_repo,
      updated_at = datetime('now')
  `).run(
    input.sentryIssueId,
    input.sentryProject,
    input.title,
    input.score,
    input.status,
    input.prUrl ?? null,
    input.branch ?? null,
    input.claudeCostUsd ?? null,
    input.errorType ?? null,
    input.eventCount ?? null,
    input.userCount ?? null,
    input.investigationPlan ?? null,
    input.secondaryPrUrl ?? null,
    input.isCrossRepo ? 1 : 0,
  )
}

export function getRecentlyProcessed(limit = 20): readonly RecordInput[] {
  return db
    .prepare('SELECT * FROM processed_issues ORDER BY created_at DESC LIMIT ?')
    .all(limit) as RecordInput[]
}
