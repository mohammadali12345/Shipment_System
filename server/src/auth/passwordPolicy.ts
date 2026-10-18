import { randomInt } from 'node:crypto'

/**
 * Password rules (decision D-6). Length matters more than tricks, so the rules are:
 *  - 12 to 128 characters
 *  - not a common or guessable password, and never the old shared development password
 *  - does not contain the person's email name or their own name
 *  - not all one repeated character or a simple run (123456…, abcdef…)
 *  - at least 6 different characters
 */
export const PASSWORD_MIN_LENGTH = 12
export const PASSWORD_MAX_LENGTH = 128

/** Always refused when they appear anywhere in the password. */
const HARD_FRAGMENTS = [
  'password', 'passw0rd', 'qwerty', 'azerty', 'letmein', 'iloveyou', 'changeme', 'monkey', 'dragon',
  'shiperp', 'devpass', 'dev123', 'abc123', '111111', '000000', '123123', '654321',
  '123456', '1q2w3e', 'zaq1', 'football', 'baseball', 'sunshine', 'princess',
  'trustno1', 'superman', 'batman', 'hello123', 'freedom', 'whatever', 'qazwsx', 'asdfgh', 'zxcvbn', 'test1234',
]

/** Everyday words: refused only when they make up most of the password, so a longer phrase is still fine. */
const SOFT_FRAGMENTS = ['admin', 'administrator', 'login', 'welcome', 'secret', 'master', 'turkey', 'lebanon', 'beirut', 'istanbul', 'company', 'shipment']

function isSimpleRun(value: string): boolean {
  const v = value.toLowerCase()
  if (new Set(v).size <= 2) return true
  let up = 0
  let down = 0
  for (let i = 1; i < v.length; i += 1) {
    const d = v.charCodeAt(i) - v.charCodeAt(i - 1)
    if (d === 1) up += 1
    if (d === -1) down += 1
  }
  return up >= v.length - 2 || down >= v.length - 2
}

export interface PasswordContext {
  email?: string
  name?: string
}

/** Returns a short, plain message when the password is not acceptable, or null when it is. */
export function passwordProblem(password: string, context: PasswordContext = {}): string | null {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters. A few words in a row make a strong password.`
  }
  if (password.length > PASSWORD_MAX_LENGTH) return `Use at most ${PASSWORD_MAX_LENGTH} characters.`
  if (password.trim().length === 0) return 'The password cannot be only spaces.'
  if (new Set(password).size < 6) return 'Use more different characters.'
  if (isSimpleRun(password)) return 'Do not use repeated characters or a simple run such as 123456 or abcdef.'
  const lower = password.toLowerCase().replace(/[\s_.-]+/g, '')
  for (const fragment of HARD_FRAGMENTS) {
    if (lower.includes(fragment)) return 'That password is too easy to guess. Choose something less common.'
  }
  for (const word of SOFT_FRAGMENTS) {
    if (lower.includes(word) && word.length / lower.length > 0.5) return 'That password is too easy to guess. Add more words or characters.'
  }
  const local = (context.email ?? '').split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '')
  if (local.length >= 4 && lower.includes(local)) return 'The password must not contain your email name.'
  for (const part of (context.name ?? '').toLowerCase().split(/\s+/)) {
    const clean = part.replace(/[^a-z0-9]/g, '')
    if (clean.length >= 4 && lower.includes(clean)) return 'The password must not contain your name.'
  }
  return null
}

/** Letters and digits without the look-alikes (0 O 1 l I) so a temporary password can be read out or typed safely. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

/**
 * A strong one-time password for the Admin to hand to a person, for example "Xk7m-Pq2w-Rt9n-Vb4c".
 * 16 random characters from 56 symbols (about 93 bits). Always passes `passwordProblem`.
 */
export function generateTemporaryPassword(): string {
  for (;;) {
    const groups: string[] = []
    for (let g = 0; g < 4; g += 1) {
      let group = ''
      for (let i = 0; i < 4; i += 1) group += ALPHABET[randomInt(ALPHABET.length)]
      groups.push(group)
    }
    const candidate = groups.join('-')
    if (passwordProblem(candidate) === null && /[a-z]/.test(candidate) && /[A-Z]/.test(candidate) && /\d/.test(candidate)) return candidate
  }
}
