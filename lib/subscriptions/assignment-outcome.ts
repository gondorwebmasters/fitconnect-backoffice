// Copia de `utils/assignment-outcome.ts` de la app, para que asignar y gestionar suscripciones
// haga lo mismo en los dos sitios: lo que cambie aquí tiene que cambiar también allí.

import { BAD_REQUEST_ERRORS, CONFLICT_ERRORS } from "@/lib/subscriptions/back-errors";
import { ACTIVE_STATUSES, getUntrimmedEnd, hasNotStarted } from "@/lib/subscriptions/future-subscriptions";
import type { GymDay } from "@/lib/subscriptions/gym-day";
import { addPeriod, daysBetween, gymDay } from "@/lib/subscriptions/gym-day";
import { getSessionPackCounter } from "@/lib/subscriptions/session-pack";

/**
 * What assigning a plan on a date will do, told before confirming. The back
 * decides — this mirrors its `subscription-start.util.ts` and the checks around
 * it in `createSubscription` (ADR 0007 there), and nothing here is sent to it.
 *
 * Everything hangs on the end of the member's last period in that same plan:
 * starting on that day is a **Renewal**, starting later is another subscription
 * after a gap, and starting before it is a **Trim** (CONTEXT-MAP.md).
 */

type AssignedPlan = {
  id: string;
  /** 0 means an **External Plan**: the platform does not charge for it. */
  amount: number;
  interval: string;
  intervalCount?: number | null;
  sessionCount?: number | null;
};

/** One of the member's subscriptions, in any state. */
export type AssignedSubscription = {
  status: string;
  closingReason?: string | null;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  creditsTotal?: number | null;
  remainingCredits?: number | null;
  plan: AssignedPlan;
  periods?: { periodStart: string; periodEnd?: string | null; originalEnd?: string | null }[] | null;
  scheduledPeriod?: { periodStart: string; periodEnd: string } | null;
};

export type RejectionReason =
  /** An External Plan grants access uncharged: only who manages plans assigns it. */
  | "needsPermission"
  /** A Trim before today: those days were already used. */
  | "trimsPast"
  /** A Trim on the first day of the period, which would leave it without any. */
  | "trimsWholePeriod"
  /** Before the end of a **Lapsed** one: those days were already used. */
  | "rewritesPeriod"
  /** The whole period would be over by today. */
  | "periodElapsed"
  /** Backdated onto another subscription to this plan. */
  | "overlapsAnother"
  /** Platform-charged, and the member already has it. */
  | "alreadyLive"
  /** Platform-charged, and the date is not today. */
  | "chargedStartsToday";

/**
 * What was already scheduled to the plan, and the day it was going to start: the
 * next period of the live subscription, or a **Future Subscription**.
 */
export type ScheduledAhead = { kind: "period" | "futureSubscription"; start: GymDay };

/**
 * `replaces` is what was scheduled and this takes the place of: at most one thing
 * is scheduled per plan, so the back always discards it, even if both would fit.
 */
export type AssignmentOutcome =
  | { kind: "renewal"; start: GymDay; replaces: ScheduledAhead | null }
  | {
      kind: "new";
      start: GymDay;
      /** Days without access since the last period ended, if it leaves any. */
      gap: { from: GymDay; days: number } | null;
      replaces: ScheduledAhead | null;
    }
  | {
      /** The current period ends on `start` instead, and the next begins there. */
      kind: "trim";
      start: GymDay;
      /** The end it would have, not counting an earlier Trim. */
      currentEnd: GymDay;
      /** Where an earlier Trim, which this one replaces, had left the end. */
      trimmedEnd: GymDay | null;
      daysLost: number;
      /** Sessions left in the Session Pack today; null if it is not one. */
      creditsLost: number | null;
      /** It starts today: effective at once, so it cannot be annulled. */
      immediate: boolean;
      replaces: ScheduledAhead | null;
    }
  | {
      kind: "rejected";
      reason: RejectionReason;
      /** End of the member's last period in this plan, if there is one. */
      periodEnd: GymDay | null;
    };

const BLOCKS_BACKDATING = [...ACTIVE_STATUSES, "past_due", "paused"];

/** What tells whether a subscription is live, lapsed or cut. */
type SubscriptionState = Pick<
  AssignedSubscription,
  "status" | "closingReason" | "currentPeriodStart" | "currentPeriodEnd"
> & { plan: { amount: number } };

const isOpen = (sub: SubscriptionState) => ACTIVE_STATUSES.includes(sub.status);

const isPeriodOver = (sub: SubscriptionState, now: Date) =>
  !!sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) <= now;

export const isLive = (sub: SubscriptionState, now: Date) =>
  isOpen(sub) && (sub.plan.amount > 0 || !isPeriodOver(sub, now));

/** Did it end because its period did? One cut by an administrator did not. */
export const isLapsed = (sub: SubscriptionState, now: Date) =>
  sub.status === "canceled" ? sub.closingReason === "expired" : isPeriodOver(sub, now);

/** A **Session Pack** never renews. */
const isRenewable = (sub: AssignedSubscription) => (sub.creditsTotal ?? sub.plan.sessionCount ?? null) === null;

const endsAt = (sub: AssignedSubscription) => (sub.currentPeriodEnd ? Date.parse(sub.currentPeriodEnd) : 0);

/** The member's last subscription to the plan and the future one, if any. */
const readHistory = (planId: string, history: AssignedSubscription[], now: Date) => {
  const toPlan = history.filter((sub) => sub.plan.id === planId && sub.closingReason !== "annulled");
  const latestFirst = toPlan.filter((sub) => !hasNotStarted(sub, now)).sort((a, b) => endsAt(b) - endsAt(a));

  return {
    toPlan,
    last: latestFirst.find((sub) => isLive(sub, now)) ?? latestFirst[0],
    future: toPlan.find((sub) => hasNotStarted(sub, now) && isOpen(sub)),
  };
};

const readScheduled = (
  last: Pick<AssignedSubscription, "scheduledPeriod"> | undefined,
  future: Pick<AssignedSubscription, "currentPeriodStart"> | undefined,
): ScheduledAhead | null => {
  if (last?.scheduledPeriod) {
    return { kind: "period", start: gymDay(last.scheduledPeriod.periodStart) };
  }
  return future?.currentPeriodStart ? { kind: "futureSubscription", start: gymDay(future.currentPeriodStart) } : null;
};

/**
 * What is scheduled to the plan as far as the lists of live and future
 * subscriptions tell, for when the history could not be read. Null is not "there
 * is nothing": a Session Pack taking over later today is in neither of them.
 */
export const getKnownScheduled = (
  planId: string,
  live: (Pick<AssignedSubscription, "scheduledPeriod"> & { plan: { id: string } })[],
  futures: (Pick<AssignedSubscription, "currentPeriodStart"> & { plan: { id: string } })[],
): ScheduledAhead | null =>
  readScheduled(
    live.find((sub) => sub.plan.id === planId && !!sub.scheduledPeriod),
    futures.find((sub) => sub.plan.id === planId),
  );

const getLastEnd = (last: AssignedSubscription, now: Date): GymDay | null => {
  const end = getUntrimmedEnd(last, now);
  return end ? gymDay(end) : null;
};

/** The date is judged as if nothing were scheduled: that is what gets replaced. */
export const anticipateAssignment = ({
  plan,
  start,
  history,
  canManagePlans,
  now = new Date(),
}: {
  plan: AssignedPlan;
  start: GymDay;
  /** All of the member's subscriptions, closed and future ones included. */
  history: AssignedSubscription[];
  /** Whether they may assign an External Plan; a platform-charged one needs none. */
  canManagePlans: boolean;
  now?: Date;
}): AssignmentOutcome => {
  const today = gymDay(now);
  const { toPlan, last, future } = readHistory(plan.id, history, now);
  const live = !!last && isLive(last, now);
  const lastEnd = last ? getLastEnd(last, now) : null;
  const replaces = readScheduled(last, future);

  const reject = (reason: RejectionReason): AssignmentOutcome => ({
    kind: "rejected",
    reason,
    periodEnd: lastEnd,
  });

  if (plan.amount > 0) {
    if (start !== today) return reject("chargedStartsToday");
    if (live && lastEnd) return reject("alreadyLive");
    return { kind: "new", start, gap: null, replaces };
  }

  if (!canManagePlans) return reject("needsPermission");

  const periodEnd = addPeriod(start, plan);
  if (start < today && periodEnd <= today) return reject("periodElapsed");

  // After a Radical Cancellation there is no period to go on from.
  const continuesFrom = last && (live || isLapsed(last, now)) ? lastEnd : null;

  if (last && continuesFrom && start < continuesFrom) {
    if (!live) return reject("rewritesPeriod");
    if (start < today) return reject("trimsPast");
    if (last.currentPeriodStart && start <= gymDay(last.currentPeriodStart)) {
      return reject("trimsWholePeriod");
    }

    const end = gymDay(last.currentPeriodEnd!);
    return {
      kind: "trim",
      start,
      currentEnd: continuesFrom,
      trimmedEnd: end < continuesFrom ? end : null,
      daysLost: daysBetween(start, continuesFrom),
      creditsLost: getSessionPackCounter(last)?.remaining ?? null,
      immediate: start === today,
      replaces,
    };
  }

  if (last && start === continuesFrom && isRenewable(last)) {
    return { kind: "renewal", start, replaces };
  }

  if (start < today) {
    const overlapsAnother = toPlan.some(
      (sub) =>
        sub !== future &&
        BLOCKS_BACKDATING.includes(sub.status) &&
        !!sub.currentPeriodStart &&
        !!sub.currentPeriodEnd &&
        gymDay(sub.currentPeriodStart) < periodEnd &&
        start < gymDay(sub.currentPeriodEnd),
    );
    if (overlapsAnother) return reject("overlapsAnother");
  }

  const days = continuesFrom ? daysBetween(continuesFrom, start) : 0;
  return {
    kind: "new",
    start,
    gap: continuesFrom && days > 0 ? { from: continuesFrom, days } : null,
    replaces,
  };
};

/**
 * The start date to offer: the end of the member's last period, when choosing it
 * goes on with that plan. A Session Pack is not renewed, but while it is live any
 * earlier date would trim it. Null leaves the date at today.
 */
export const proposeStart = ({
  plan,
  history,
  canManagePlans,
  now = new Date(),
}: {
  plan: AssignedPlan;
  history: AssignedSubscription[];
  canManagePlans: boolean;
  now?: Date;
}): GymDay | null => {
  const { last } = readHistory(plan.id, history, now);
  const start = last ? getLastEnd(last, now) : null;
  if (!last || !start) return null;

  const { kind } = anticipateAssignment({ plan, start, history, canManagePlans, now });
  return kind === "renewal" || (kind === "new" && isLive(last, now)) ? start : null;
};

/**
 * The `startDate` of the request. An External Plan always names its day, also
 * today: null means "now" to the back, so a renewal or a Trim confirmed just
 * before midnight would land on another day than the one shown. A platform-charged
 * plan starts when it is charged, and naming a day that is over would refuse it.
 */
export const getStartDateToSend = ({
  plan,
  start,
  today,
}: {
  plan: Pick<AssignedPlan, "amount">;
  start: GymDay;
  today: GymDay;
}): GymDay | null => (plan.amount > 0 && start === today ? null : start);

/**
 * Identifies the Trim notice an administrator accepts: the date, the plan, the
 * member and what is lost. An acceptance is only good for the notice it was given
 * to, so it is compared by this key. Null when there is nothing to accept.
 */
export const getTrimKey = ({
  planId,
  userId,
  outcome,
}: {
  planId: string;
  userId: string;
  outcome: AssignmentOutcome | null;
}): string | null => (outcome?.kind === "trim" ? JSON.stringify([userId, planId, outcome]) : null);

const DATE_REFUSALS: string[] = [
  CONFLICT_ERRORS.USER_ALREADY_ACTIVE_IN_PLAN,
  CONFLICT_ERRORS.BACKDATED_OVERLAPS_EXISTING_ENTITLEMENT,
  CONFLICT_ERRORS.START_BEFORE_LAST_PERIOD_END,
  BAD_REQUEST_ERRORS.TRIM_LEAVES_NO_PERIOD,
  BAD_REQUEST_ERRORS.BACKDATED_PERIOD_ALREADY_ELAPSED,
];

/**
 * Whether the back refused the date. After an outcome that allowed it, this means
 * the member's subscriptions changed since they were read.
 */
export const isDateRefusal = (message: string): boolean => DATE_REFUSALS.some((refusal) => message.includes(refusal));
