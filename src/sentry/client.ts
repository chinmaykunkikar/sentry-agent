import { config } from '../config.ts'
import type { SentryIssue, SentryIssueDetail } from './types.ts'

const BASE_URL = 'https://sentry.io/api/0'

async function sentryFetch<T>(path: string): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${config.sentryAuthToken}`,
    },
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(`Sentry API ${response.status}: ${body}`)
  }

  return response.json() as Promise<T>
}

interface ListIssuesOptions {
  readonly statsPeriod?: string
  readonly query?: string
  readonly sort?: string
  readonly limit?: number
}

export async function listIssues(
  projectSlug: string,
  options: ListIssuesOptions = {},
): Promise<readonly SentryIssue[]> {
  const params = new URLSearchParams({
    query: options.query ?? 'is:unresolved',
    statsPeriod: options.statsPeriod ?? '24h',
    sort: options.sort ?? 'freq',
    limit: String(options.limit ?? 25),
  })

  return sentryFetch<SentryIssue[]>(
    `/projects/${config.sentryOrg}/${projectSlug}/issues/?${params}`,
  )
}

export async function getIssueDetail(
  issueId: string,
): Promise<SentryIssueDetail> {
  return sentryFetch<SentryIssueDetail>(`/issues/${issueId}/`)
}

export async function getLatestEvent(
  issueId: string,
): Promise<Record<string, unknown>> {
  const event = await sentryFetch<Record<string, unknown>>(
    `/issues/${issueId}/events/latest/`,
  )

  return {
    eventID: event.eventID,
    context: event.context,
    contexts: event.contexts,
    entries: (event.entries as Array<Record<string, unknown>> | undefined)
      ?.filter((e) => {
        const type = e.type as string
        return type === 'exception' || type === 'breadcrumbs' || type === 'request'
      }),
    tags: event.tags,
    user: event.user,
    sdk: event.sdk,
    message: event.message,
  }
}
