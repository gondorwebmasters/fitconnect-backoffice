/**
 * Rechazos del back al asignar o gestionar suscripciones. Llegan como excepción
 * (GraphQL error) y el texto del mensaje es el único identificador que cruza la
 * API: ver `errors.util.ts` allí.
 */
export const FORBIDDEN_ERRORS = {
  NOT_AUTHORIZED: "You are not authorized to perform this action",
} as const;

export const BAD_REQUEST_ERRORS = {
  ONLY_ACTIVE_OR_TRIAL_CAN_CHANGE_PLAN: "Only active or trialing subscriptions can change plan",
  NEW_PLAN_SAME_AS_CURRENT: "New plan is the same as the current plan",
  CANNOT_CHANGE_PLAN_WITH_SESSION_PACK: "Plan changes into or out of a session pack are not allowed",
  PAID_PLAN_MUST_START_TODAY: "Paid subscriptions must start today",
  BACKDATED_PERIOD_ALREADY_ELAPSED: "the resulting period has already fully elapsed",
  TRIM_LEAVES_NO_PERIOD: "Cannot start the next period that early",
  SUBSCRIPTION_NOT_PAUSED: "Subscription is not paused",
  SUBSCRIPTION_ALREADY_CLOSED: "Subscription is already closed",
  NO_SCHEDULED_PERIOD: "There is no scheduled period to annul",
} as const;

export const CONFLICT_ERRORS = {
  USER_ALREADY_ACTIVE_IN_PLAN: "User already has an active subscription to this plan",
  BACKDATED_OVERLAPS_EXISTING_ENTITLEMENT: "it overlaps an existing active entitlement",
  START_BEFORE_LAST_PERIOD_END: "Cannot start before the end of the last period of this plan",
  FUTURE_SUBSCRIPTION_BLOCKS_UNDO: "Cannot undo the cancellation: a future subscription",
} as const;

/** Clave de texto de cada rechazo, dentro de `errors` de la pantalla que lo muestra. */
const ASSIGNMENT_KEYS = {
  [FORBIDDEN_ERRORS.NOT_AUTHORIZED]: "notAuthorized",
  [CONFLICT_ERRORS.USER_ALREADY_ACTIVE_IN_PLAN]: "alreadyLiveInPlan",
  [CONFLICT_ERRORS.BACKDATED_OVERLAPS_EXISTING_ENTITLEMENT]: "backdatedOverlaps",
  [CONFLICT_ERRORS.START_BEFORE_LAST_PERIOD_END]: "startBeforeLastPeriodEnd",
  [BAD_REQUEST_ERRORS.TRIM_LEAVES_NO_PERIOD]: "trimLeavesNoPeriod",
  [BAD_REQUEST_ERRORS.BACKDATED_PERIOD_ALREADY_ELAPSED]: "backdatedElapsed",
  [BAD_REQUEST_ERRORS.PAID_PLAN_MUST_START_TODAY]: "paidMustStartToday",
  [BAD_REQUEST_ERRORS.NEW_PLAN_SAME_AS_CURRENT]: "samePlan",
  [BAD_REQUEST_ERRORS.ONLY_ACTIVE_OR_TRIAL_CAN_CHANGE_PLAN]: "notChangeable",
  [BAD_REQUEST_ERRORS.CANNOT_CHANGE_PLAN_WITH_SESSION_PACK]: "changeWithSessionPack",
} as const;

const MANAGEMENT_KEYS = {
  [FORBIDDEN_ERRORS.NOT_AUTHORIZED]: "notAuthorized",
  [CONFLICT_ERRORS.USER_ALREADY_ACTIVE_IN_PLAN]: "alreadyLiveInPlan",
  [BAD_REQUEST_ERRORS.SUBSCRIPTION_NOT_PAUSED]: "notPaused",
  [CONFLICT_ERRORS.FUTURE_SUBSCRIPTION_BLOCKS_UNDO]: "futureBlocksUndo",
  [BAD_REQUEST_ERRORS.SUBSCRIPTION_ALREADY_CLOSED]: "alreadyClosed",
  [BAD_REQUEST_ERRORS.NO_SCHEDULED_PERIOD]: "noScheduledPeriod",
} as const;

function findKey<Key extends string>(keys: Record<string, Key>, message: string): Key | undefined {
  return Object.entries(keys).find(([refusal]) => message.includes(refusal))?.[1];
}

export const assignmentErrorKey = (message: string) => findKey(ASSIGNMENT_KEYS, message) ?? "couldNotAssign";

export const managementErrorKey = (message: string) => findKey(MANAGEMENT_KEYS, message) ?? "unexpected";
