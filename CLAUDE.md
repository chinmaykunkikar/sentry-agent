# Sentry Agent

AI agent that monitors Sentry errors and auto-fixes them by creating PRs.

## When fixing Sentry errors

- Use the Sentry MCP tools (`get_issue_details`, `get_sentry_resource`) to fetch full error context
- Follow the sentry-fix skill pattern: parse event, find code, diagnose root cause, fix, verify
- Apply minimal fixes that address the root cause, not just the symptom
- Do not refactor surrounding code
- Run available linters or type checks after fixing
- If the error originates from the backend API (500 response), fix it in the API code, not by adding error handling in the frontend

## Issue routing

- Sentry issues on `airtribe-web` with `airtribe.live/creator` in the URL are NOT from cohort-live-web. They belong to the **xaviers-dashboard** repo (internal ops dashboard). Do not attempt to fix these in cohort-live-web.
- Timeout-related issues are likely caused by Datadog APM instrumentation overhead, not application code. Use Datadog MCP tools to investigate traces and APM data before assuming a code fix is needed.

## MCP tools available during investigation

- **Sentry MCP**: `get_issue_details`, `get_sentry_resource` for error context, stack traces, breadcrumbs
- **Datadog MCP**: `search_datadog_spans`, `get_datadog_trace`, `search_datadog_logs`, `apm_search_spans` for APM traces, latency analysis, and timeout investigation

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
