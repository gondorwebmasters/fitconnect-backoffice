// Copia de `utils/session-pack.ts` de la app, para que asignar y gestionar suscripciones
// haga lo mismo en los dos sitios: lo que cambie aquí tiene que cambiar también allí.

/**
 * Session Pack (Bono) helpers.
 *
 * Credits are read **per subscription**: a member may hold two packs at once, so
 * there is no such thing as "the" credit balance (ADR 0006). Every helper here
 * takes one subscription — one entry of the Entitlement, see
 * `utils/entitlement.ts`. `remainingCredits` is null for an unlimited plan, so
 * only a strict 0 means "pack used up"; the subscription stays ACTIVE until its
 * period ends, only new bookings are blocked.
 */
export type SessionPackSubscription = {
  remainingCredits?: number | null;
  /** Snapshot de créditos del bono (N). Puede faltar en backs antiguos. */
  creditsTotal?: number | null;
} | null;

export type SessionPackCounter = {
  /** X en "te quedan X de N"; nunca negativo. */
  remaining: number;
  /** N; null si el payload no lo trae. */
  total: number | null;
};

/**
 * Counter for "Te quedan X de N sesiones" **of this subscription**. Null for an
 * unlimited plan or no subscription (`remainingCredits` null), so the caller
 * renders nothing.
 */
export const getSessionPackCounter = (subscription: SessionPackSubscription | undefined): SessionPackCounter | null => {
  const remaining = subscription?.remainingCredits;
  if (remaining === null || remaining === undefined) return null;

  return {
    remaining: Math.max(0, remaining),
    total: subscription?.creditsTotal ?? null,
  };
};

/**
 * `Plan.sessionCount` normalised: null means a classic time-based plan
 * (unlimited sessions), so only a positive count marks a Session Pack.
 */
export const getPlanSessionCount = (plan: { sessionCount?: number | null } | null | undefined): number | null => {
  const count = plan?.sessionCount;
  return count && count > 0 ? count : null;
};
