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
