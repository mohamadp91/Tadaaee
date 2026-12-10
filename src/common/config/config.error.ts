export interface ConfigIssue {
  readonly variable: string
  readonly message: string
}

export class ConfigError extends Error {
  readonly issues: readonly ConfigIssue[]

  constructor(issues: readonly ConfigIssue[]) {
    const lines = issues.map((issue) => `  - ${issue.variable}: ${issue.message}`)
    super(`Invalid configuration (${issues.length} problem(s)):\n${lines.join('\n')}`)
    this.name = 'ConfigError'
    this.issues = issues
  }
}
