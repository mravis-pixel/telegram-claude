const REQUIRED_VARS = [
  'TELEGRAM_BOT_TOKEN',
  'ANTHROPIC_API_KEY',
  'TURSO_DATABASE_URL',
  'TURSO_AUTH_TOKEN',
  'ALLOWED_CHAT_ID',
] as const

type EnvKey = typeof REQUIRED_VARS[number]

for (const key of REQUIRED_VARS) {
  if (!process.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`)
  }
}

export const env = Object.fromEntries(
  REQUIRED_VARS.map(k => [k, process.env[k]!])
) as Record<EnvKey, string>
