# sentry-agent

An AI agent that monitors Sentry for errors, triages them by severity, and auto-fixes them by creating pull requests. Uses Claude Code CLI for code analysis and repair.

## How it works

```
Sentry API → Fetch unresolved issues
     ↓
Filter → Skip already-processed, muted, auth errors (401/403)
     ↓
Score → Rank by event count, affected users, recency, regression status
     ↓
Fix → Clone repo, create branch, run Claude CLI with Sentry context
     ↓
PR → Push branch, create pull request via GitHub CLI
     ↓
Notify → Post to Slack with error summary and PR link
```

The agent processes the top 3 highest-scored issues per run. It never merges; all fixes go through PR review.

## Setup

```bash
pnpm install
cp .env.example .env
```

Fill in `.env`:

```
SENTRY_AUTH_TOKEN=your-sentry-token
SENTRY_ORG=your-org
SLACK_BOT_TOKEN=xoxb-your-bot-token
SLACK_CHANNEL=C0123456789
```

Prerequisites:
- `claude` CLI installed and authenticated
- `gh` CLI installed and authenticated (`gh auth login`)
- Sentry auth token with `project:read` and `event:read` scopes

## Usage

```bash
# One-shot run (process issues once and exit)
pnpm once

# Scheduled mode (runs every 4 hours by default)
pnpm start
```

Configure the schedule via the `SCHEDULE` env var (cron expression).

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `SENTRY_AUTH_TOKEN` | required | Sentry API bearer token |
| `SENTRY_ORG` | required | Sentry organization slug |
| `SLACK_BOT_TOKEN` | optional | Slack bot OAuth token |
| `SLACK_CHANNEL` | optional | Slack channel ID for notifications |
| `SCHEDULE` | `0 */4 * * *` | Cron expression for scheduled runs |
| `MAX_ISSUES_PER_RUN` | `3` | Max issues to process per run |
| `MIN_SCORE_THRESHOLD` | `0.3` | Minimum triage score (0-1) to attempt a fix |
| `CLAUDE_MODEL` | `sonnet` | Claude model for fixes |
| `CLAUDE_MAX_BUDGET` | `2.00` | Max USD spend per fix attempt |

## Triage scoring

Each issue gets a 0-1 score based on:

- **Event count** (30%) — more occurrences = higher priority
- **Affected users** (30%) — more users = higher priority
- **Recency** (20%) — seen in the last few hours scores higher
- **Regression** (20%) — regressions get a boost

Issues below the threshold are skipped. Auth errors (401, 403) and info/warning levels are filtered out entirely.

## Tech stack

- TypeScript + tsx
- better-sqlite3 for state tracking (processed issues, dedup)
- node-cron for scheduling
- Native fetch for Sentry API + Slack API
- Claude Code CLI for code analysis and fixes
- GitHub CLI for PR creation
