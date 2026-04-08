import { config } from '../config.ts'
import type { SentryIssue } from '../sentry/types.ts'

interface SlackApiResponse {
  readonly ok: boolean
  readonly error?: string
}

export async function notifySlack(
  issue: SentryIssue,
  prUrl: string,
  score: number,
  secondaryPrUrl?: string,
): Promise<void> {
  if (!config.slackBotToken || !config.slackChannel) {
    console.log(`[${issue.shortId}] Slack notification skipped (no bot token or channel)`)
    return
  }

  const sentryUrl = `https://sentry.io/organizations/${config.sentryOrg}/issues/${issue.id}/`

  const payload = {
    channel: config.slackChannel,
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: secondaryPrUrl
            ? 'Sentry Deep-Fix: Cross-Repo PRs Created'
            : 'Sentry Deep-Fix: PR Created',
        },
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*Error:* ${issue.title}` },
          { type: 'mrkdwn', text: `*Project:* ${issue.project.slug}` },
          {
            type: 'mrkdwn',
            text: `*Events:* ${issue.count} | *Users:* ${issue.userCount}`,
          },
          { type: 'mrkdwn', text: `*Score:* ${score.toFixed(2)}` },
        ],
      },
      {
        type: 'actions',
        elements: [
          {
            type: 'button',
            text: { type: 'plain_text', text: 'View PR' },
            url: prUrl,
          },
          ...(secondaryPrUrl
            ? [{
                type: 'button' as const,
                text: { type: 'plain_text' as const, text: 'View Cross-Repo PR' },
                url: secondaryPrUrl,
              }]
            : []),
          {
            type: 'button',
            text: { type: 'plain_text', text: 'View Sentry Issue' },
            url: sentryUrl,
          },
        ],
      },
    ],
  }

  const response = await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${config.slackBotToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })

  const data = await response.json() as SlackApiResponse

  if (!data.ok) {
    console.error(
      `[${issue.shortId}] Slack notification failed: ${data.error}`,
    )
  }
}
