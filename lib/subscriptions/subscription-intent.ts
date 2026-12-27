// Copia de `utils/subscription-intent.ts` de la app, para que asignar y gestionar suscripciones
// haga lo mismo en los dos sitios: lo que cambie aquí tiene que cambiar también allí.

/**
 * What the caller *means* when they pick a plan for a member.
 *
 * The panel used to infer this from the member's live subscriptions and the start
 * date, re-implementing the back's branching on the client — including the
 * assumption that a member with more than one live subscription cannot be sold
 * another, which the Entitlement makes false. That copy is gone: the intent is
 * **stated**, one route per intent, and the back decides whether it is allowed
 * (ADR 0006).
 */
export type SubscriptionIntent =
  /** `createSubscription` — adds to the Entitlement, touching nothing else. */
  | "add"
  /** `changePlan` — migrates one named subscription onto another plan. */
  | "changePlan";

/**
 * Which intents the UI may offer. This is an affordance question, not a rule:
 * no date is compared, no plan is compared and the size of the Entitlement
 * imposes no limit. Every refusal still comes from the back.
 *
 * `changePlan` needs a subscription to migrate, so it needs a migratable one
 * (see `getMigratableSubscriptions`). Adding is always on offer.
 */
export const getAvailableIntents = ({ migratableCount }: { migratableCount: number }): SubscriptionIntent[] =>
  migratableCount > 0 ? ["add", "changePlan"] : ["add"];

/**
 * The live subscriptions `changePlan` may migrate onto `planId`: every one not
 * already on it. Migrating a subscription onto its own plan is a request the
 * back always refuses with `NEW_PLAN_SAME_AS_CURRENT`, so it is never offered.
 */
export const getMigratableSubscriptions = <T extends { plan: { id: string } }>({
  planId,
  live,
}: {
  planId: string;
  live: T[];
}): T[] => live.filter((sub) => sub.plan.id !== planId);

/** The intent to preselect: the first on offer, or null when none is. */
export const getDefaultIntent = (intents: SubscriptionIntent[]): SubscriptionIntent | null => intents[0] ?? null;

/**
 * Whether `changePlan` would be refused with `USER_ALREADY_ACTIVE_IN_PLAN`: two
 * live subscriptions to the **same plan** never coexist (ADR 0006, decision 7).
 * It collides with another live subscription to the target plan — never with the
 * one being migrated. Mirrors the back so the button can be disabled up front;
 * the back still has the last word.
 *
 * What `add` does depends on the date: that is `anticipateAssignment`'s question.
 */
export const collidesWithLivePlan = ({
  planId,
  live,
  subscriptionToChange,
}: {
  planId: string;
  live: { id: string; plan: { id: string } }[];
  subscriptionToChange: string | null;
}): boolean => live.some((sub) => sub.plan.id === planId && sub.id !== subscriptionToChange);
