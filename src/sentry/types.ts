export interface SentryIssue {
  readonly id: string
  readonly shortId: string
  readonly title: string
  readonly culprit: string
  readonly count: string
  readonly userCount: number
  readonly firstSeen: string
  readonly lastSeen: string
  readonly level: string
  readonly status: string
  readonly isRegression: boolean
  readonly type: string
  readonly metadata: {
    readonly type?: string
    readonly value?: string
    readonly filename?: string
    readonly function?: string
  }
  readonly project: {
    readonly id: string
    readonly slug: string
    readonly name: string
  }
  readonly statusDetails: Record<string, unknown>
}

export interface SentryIssueDetail extends SentryIssue {
  readonly permalink: string
  readonly platform: string
  readonly logger: string | null
  readonly tags: ReadonlyArray<{ readonly key: string; readonly value: string }>
}

export interface InvestigationPlan {
  readonly observedSymptom: string
  readonly suspectedRootCause: string
  readonly affectedRepos: readonly string[]
  readonly preventionStrategy: string
  readonly rawMarkdown: string
}
