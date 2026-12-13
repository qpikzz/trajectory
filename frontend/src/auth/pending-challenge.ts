export type ChallengeKind = 'login' | 'registration'

export interface PendingChallenge {
  kind: ChallengeKind
  challengeId: string
  expiresAt: number
}

/**
 * The challenge id is kept only in memory: a reload of the code screen must not
 * restore it from storage and must send the visitor back to the start.
 */
export const CODE_TTL_SECONDS = 600

let pending: PendingChallenge | null = null

export function rememberChallenge(
  kind: ChallengeKind,
  challengeId: string,
  expiresInSeconds: number,
): PendingChallenge {
  pending = {
    kind,
    challengeId,
    expiresAt: Date.now() + expiresInSeconds * 1000,
  }
  return pending
}

export function peekChallenge(kind: ChallengeKind): PendingChallenge | null {
  return pending && pending.kind === kind ? pending : null
}

export function clearChallenge() {
  pending = null
}
