// Copia de `utils/member-subscriptions.ts` de la app, para que asignar y gestionar suscripciones
// haga lo mismo en los dos sitios: lo que cambie aquí tiene que cambiar también allí.

import { isLapsed, isLive } from "@/lib/subscriptions/assignment-outcome";
import { ACTIVE_STATUSES, hasNotStarted } from "@/lib/subscriptions/future-subscriptions";

/** One of the member's subscriptions, as `ListUserSubscriptions` brings it. */
export type MemberSubscription = {
  id: string;
  status: string;
  closingReason?: string | null;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  plan: { id: string; amount: number };
};

const isCurrent = (sub: MemberSubscription, now: Date) => isLive(sub, now) && !hasNotStarted(sub, now);

const time = (date?: string | null) => (date ? Date.parse(date) : 0);

/**
 * What the member's sheet shows besides the live subscriptions.
 *
 * - `futures`: those of the back plus any it lists nowhere, because its list
 *   starts tomorrow and a **Session Pack** may take over later today.
 * - `lapsed`: the last **Lapsed** one of each plan the member does not have live.
 *   It is not a history: one cut by an administrator is not there.
 */
export const groupMemberSubscriptions = <
  Future extends { id: string; currentPeriodStart?: string | null },
  Past extends MemberSubscription,
>({
  live,
  futures,
  history,
  now = new Date(),
}: {
  live: { id: string }[];
  futures: Future[];
  history: Past[];
  now?: Date;
}): { futures: (Future | Past)[]; lapsed: Past[] } => {
  const listed = new Set([...live, ...futures].map(({ id }) => id));
  const unlisted = history.filter(
    (sub) => !listed.has(sub.id) && ACTIVE_STATUSES.includes(sub.status) && hasNotStarted(sub, now),
  );

  const livePlans = new Set(history.filter((sub) => isCurrent(sub, now)).map((sub) => sub.plan.id));
  const lapsed = history
    .filter(
      (sub) =>
        // Past due or paused: its period may be over, but it is not closed.
        [...ACTIVE_STATUSES, "canceled"].includes(sub.status) &&
        !isLive(sub, now) &&
        isLapsed(sub, now) &&
        !livePlans.has(sub.plan.id),
    )
    .sort((a, b) => time(b.currentPeriodEnd) - time(a.currentPeriodEnd));

  return {
    futures: [...futures, ...unlisted].sort((a, b) => time(a.currentPeriodStart) - time(b.currentPeriodStart)),
    lapsed: lapsed.filter((sub, index) => lapsed.findIndex(({ plan }) => plan.id === sub.plan.id) === index),
  };
};
