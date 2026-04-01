# Sentry Agent

AI agent that monitors Sentry errors and auto-fixes them by creating PRs.

## When fixing Sentry errors

- Use the Sentry MCP tools (`get_issue_details`, `get_sentry_resource`) to fetch full error context
- Follow the sentry-fix skill pattern: parse event, find code, diagnose root cause, fix, verify
- Apply minimal fixes that address the root cause, not just the symptom
- Do not refactor surrounding code
- Run available linters or type checks after fixing
- If the error originates from the backend API (500 response), fix it in the API code, not by adding error handling in the frontend

## Common root causes to check

- Undefined property access (obj.property where obj is null/undefined)
- Race conditions (async state access after unmount or timeout)
- Missing data from API responses (assuming fields exist without validation)
- Stale closures with wrong dependency arrays
- Type mismatches between frontend expectations and API responses

## Project structure

- `src/index.ts` - Entry point with scheduling
- `src/sentry/` - Sentry API client (lightweight, for triage only)
- `src/triage/` - Issue filtering and scoring
- `src/fixer/` - Git operations, Claude CLI integration, PR creation
- `src/notify/` - Slack notifications
- `src/state/` - SQLite state management
