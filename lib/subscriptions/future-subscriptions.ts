// Copia de `utils/future-subscriptions.ts` de la app, para que asignar y gestionar suscripciones
// haga lo mismo en los dos sitios: lo que cambie aquí tiene que cambiar también allí.

import type { GymDay } from "@/lib/subscriptions/gym-day";
import { gymDay } from "@/lib/subscriptions/gym-day";

/** The statuses that grant access, or will once the subscription starts. */
export const ACTIVE_STATUSES = ["active", "trialing"];

/**
 * By instant, like the back when it annuls or replaces one: a **Session Pack** may
 * take over from another later today.
 */
export const hasNotStarted = ({ currentPeriodStart }: { currentPeriodStart?: string | null }, now: Date): boolean =>
  !!currentPeriodStart && new Date(currentPeriodStart) > now;

/**
 * A **Future Subscription**: scheduled, granting no access yet, and so outside
 * the Entitlement (CONTEXT-MAP.md). Only what these helpers need from one.
 */
type FutureSubscription = {
  id: string;
  plan: { id: string };
  currentPeriodStart?: string | null;
};

/**
 * The same-plan Future Subscription that takes over from a live one **without a
 * gap**, so the screen can say it continues rather than ends. Going on with a
 * plan is now a **Renewal** of the same subscription: this only covers chains
 * created before that, and a Session Pack bought to follow another.
 *
 * With days in between, or a future to another plan, the live one really ends.
 */
export const getContinuingFuture = <T extends FutureSubscription>(
  live: {
    plan: { id: string };
    cancelAtPeriodEnd?: boolean | null;
    currentPeriodEnd?: string | null;
  },
  futures: T[],
): T | null => {
  const { cancelAtPeriodEnd, currentPeriodEnd } = live;
  if (!cancelAtPeriodEnd || !currentPeriodEnd) return null;

  const lastDay = gymDay(currentPeriodEnd);
  return (
    futures.find(
      (sub) => sub.plan.id === live.plan.id && !!sub.currentPeriodStart && gymDay(sub.currentPeriodStart) <= lastDay,
    ) ?? null
  );
};

/**
 * Until when a subscription grants access: `currentPeriodEnd` is only the end of
 * the period in progress, and a renewed one goes on to its scheduled period.
 */
export const getAccessEnd = (subscription: {
  currentPeriodEnd?: string | null;
  scheduledPeriod?: { periodEnd: string } | null;
}): string | null => subscription.scheduledPeriod?.periodEnd ?? subscription.currentPeriodEnd ?? null;

/** What comes after the period in progress of a live subscription. */
export type Continuation =
  /** A **Renewal** is scheduled: access goes on, without charge, `until` then. */
  | { kind: "renewed"; until: string }
  /** It stops, but a same-plan Future Subscription takes over without a gap. */
  | { kind: "continues"; on: string }
  | { kind: "ends" }
  /** Nothing stops it from renewing by itself. */
  | { kind: "renews" };

export const getContinuation = (
  live: Parameters<typeof getContinuingFuture>[0] & {
    scheduledPeriod?: { periodEnd: string } | null;
  },
  futures: FutureSubscription[],
): Continuation => {
  if (live.scheduledPeriod) return { kind: "renewed", until: live.scheduledPeriod.periodEnd };

  const next = getContinuingFuture(live, futures);
  if (next?.currentPeriodStart) return { kind: "continues", on: next.currentPeriodStart };
  return { kind: live.cancelAtPeriodEnd ? "ends" : "renews" };
};

type Period = { periodStart: string; periodEnd?: string | null; originalEnd?: string | null };

type TrimmableSubscription = {
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  periods?: Period[] | null;
};

/**
 * The period the subscription's dates describe. It starts when they do, except
 * after pausing and resuming an External Plan: access counts again from that day,
 * within the same period, so it is the latest one that covers it.
 */
const findCurrentPeriod = (periods: Period[], currentPeriodStart: string): Period | undefined => {
  const start = Date.parse(currentPeriodStart);
  return periods
    .filter(({ periodStart, periodEnd }) => {
      const from = Date.parse(periodStart);
      return from === start || (from < start && !!periodEnd && Date.parse(periodEnd) > start);
    })
    .sort((a, b) => Date.parse(b.periodStart) - Date.parse(a.periodStart))[0];
};

/**
 * The end of the current period without a **Trim** that can still be undone: the
 * one it goes back to if what follows is annulled or replaced. Mirrors the back's
 * `getUntrimmedEnd`; a period that is over keeps `originalEnd` only as a record.
 */
export const getUntrimmedEnd = (
  { currentPeriodStart, currentPeriodEnd, periods }: TrimmableSubscription,
  now: Date,
): string | null => {
  if (!currentPeriodEnd) return null;
  if (!currentPeriodStart || new Date(currentPeriodEnd) <= now) return currentPeriodEnd;

  return findCurrentPeriod(periods ?? [], currentPeriodStart)?.originalEnd ?? currentPeriodEnd;
};

/**
 * The end the member gets back by annulling what is scheduled to a plan, or null
 * if no Trim took any day. It may belong to another subscription than the annulled
 * one: a **Session Pack** is trimmed by the next pack.
 */
export const getRecoveredEnd = (
  planId: string,
  history: (TrimmableSubscription & { plan: { id: string } })[],
  now: Date = new Date(),
): GymDay | null => {
  for (const subscription of history) {
    const end = getUntrimmedEnd(subscription, now);
    if (subscription.plan.id !== planId || !end || !subscription.currentPeriodEnd) continue;
    if (gymDay(end) > gymDay(subscription.currentPeriodEnd)) return gymDay(end);
  }
  return null;
};
