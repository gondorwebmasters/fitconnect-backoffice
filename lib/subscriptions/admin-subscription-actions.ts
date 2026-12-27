// Copia de `utils/admin-subscription-actions.ts` de la app, para que asignar y gestionar suscripciones
// haga lo mismo en los dos sitios: lo que cambie aquí tiene que cambiar también allí.

import { ACTIVE_STATUSES, hasNotStarted } from "@/lib/subscriptions/future-subscriptions";

/**
 * What an administrator may do to one of a member's subscriptions (Deferred
 * Cancellation, Radical Cancellation and Undo Cancellation in CONTEXT-MAP.md).
 *
 * - `cancel`: deferred — the member keeps access until the paid period ends.
 * - `radicalCancel`: immediate — the member loses the remaining days.
 * - `undoCancel`: withdraw a scheduled deferred cancellation. Not on an **External
 *   Plan** of the gym: it closes at the end of its period whatever the flag says, so
 *   there is nothing to undo. A global plan does depend on it.
 * - `annul`: radical cancellation of a Future Subscription, which never granted
 *   access, so deferring it makes no sense.
 * - `annulScheduledPeriod`: drop a **Renewal** that has not started; the
 *   subscription ends with its current period again.
 *
 * Mirrors the back's rules so the app never offers an action the back refuses.
 */
export type AdminSubscriptionAction = "cancel" | "radicalCancel" | "undoCancel" | "annul" | "annulScheduledPeriod";

export type AdminActionableSubscription = {
  status?: string | null;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean | null;
  scheduledPeriod?: { periodStart: string } | null;
  plan?: { amount?: number | null; isGlobal?: boolean | null } | null;
};

/** Mirrors the back's `ENDS_WITH_ITS_PERIOD`: it never renews by itself. */
const alwaysClosesAtPeriodEnd = ({ plan }: AdminActionableSubscription): boolean =>
  plan?.amount === 0 && plan.isGlobal === false;

export function adminSubscriptionActions(
  subscription: AdminActionableSubscription,
  now: Date = new Date(),
): AdminSubscriptionAction[] {
  const status = subscription.status?.toLowerCase();
  const periodEnd = subscription.currentPeriodEnd ? new Date(subscription.currentPeriodEnd) : null;

  // Closed: canceled, or its period is over. Nothing left to cancel.
  if (status === "canceled" || status === "incomplete_expired") return [];
  if (periodEnd && periodEnd.getTime() <= now.getTime()) return [];

  if (hasNotStarted(subscription, now)) return ["annul"];

  // Also by instant: once it starts, only a Radical Cancellation cuts it.
  const { scheduledPeriod } = subscription;
  const annulments: AdminSubscriptionAction[] =
    scheduledPeriod && new Date(scheduledPeriod.periodStart) > now ? ["annulScheduledPeriod"] : [];

  if (subscription.cancelAtPeriodEnd) {
    return alwaysClosesAtPeriodEnd(subscription)
      ? [...annulments, "radicalCancel"]
      : [...annulments, "undoCancel", "radicalCancel"];
  }
  if (status && ACTIVE_STATUSES.includes(status)) {
    return [...annulments, "cancel", "radicalCancel"];
  }
  return [...annulments, "radicalCancel"];
}
