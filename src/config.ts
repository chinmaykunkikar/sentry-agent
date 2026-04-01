import 'dotenv/config'

interface ProjectConfig {
  readonly github: string
  readonly local: string
  readonly sentryProject: string
}

interface Config {
  readonly sentryAuthToken: string
  readonly sentryOrg: string
  readonly slackBotToken: string
  readonly slackChannel: string
  readonly schedule: string
  readonly maxIssuesPerRun: number
  readonly minScoreThreshold: number
  readonly claudeModel: string
  readonly claudeMaxBudget: string
  readonly reposDir: string
  readonly dbPath: string
  readonly projects: Record<string, ProjectConfig>
}

function requireEnv(key: string): string {
  const value = process.env[key]
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`)
  }
  return value
}

export const config: Config = {
  sentryAuthToken: requireEnv('SENTRY_AUTH_TOKEN'),
  sentryOrg: process.env.SENTRY_ORG ?? 'airtribe-live',
  slackBotToken: process.env.SLACK_BOT_TOKEN ?? '',
  slackChannel: process.env.SLACK_CHANNEL ?? '',
  schedule: process.env.SCHEDULE ?? '0 */4 * * *',
  maxIssuesPerRun: parseInt(process.env.MAX_ISSUES_PER_RUN ?? '3', 10),
  minScoreThreshold: parseFloat(process.env.MIN_SCORE_THRESHOLD ?? '0.3'),
  claudeModel: process.env.CLAUDE_MODEL ?? 'sonnet',
  claudeMaxBudget: process.env.CLAUDE_MAX_BUDGET ?? '2.00',
  reposDir: new URL('../data/repos', import.meta.url).pathname,
  dbPath: new URL('../data/sentry-agent.db', import.meta.url).pathname,
  projects: {
    'airtribe-web': {
      github: 'airtribe-live/cohort-live-web',
      local: 'cohort-live-web',
      sentryProject: 'airtribe-web',
    },
    'airtribe-api': {
      github: 'airtribe-live/mycohort-api',
      local: 'mycohort-api',
      sentryProject: 'airtribe-api',
    },
  },
}
