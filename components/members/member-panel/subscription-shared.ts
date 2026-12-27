import type { StatusTone } from "@/components/mui/status-chip";
import {
  GET_ACTIVE_SUBSCRIPTION,
  GET_FUTURE_SUBSCRIPTIONS,
  LIST_USER_SUBSCRIPTIONS,
} from "@/lib/graphql/subscriptions";
import type { SubscriptionStatus } from "@/lib/graphql/types";

export const SUBSCRIPTION_STATUS_TONES: Record<SubscriptionStatus, StatusTone> = {
  active: "positive",
  trialing: "neutral",
  past_due: "warning",
  paused: "muted",
  canceled: "muted",
  unpaid: "negative",
  incomplete: "warning",
  incomplete_expired: "muted",
};

/**
 * Las consultas de la pestaña que se releen tras cualquier cambio: tocar una
 * suscripción puede cambiar otra (anular una futura devuelve días a la vigente).
 */
export const SUBSCRIPTION_QUERIES = [GET_ACTIVE_SUBSCRIPTION, GET_FUTURE_SUBSCRIPTIONS, LIST_USER_SUBSCRIPTIONS];
