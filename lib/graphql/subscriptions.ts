import { gql } from "@apollo/client";

export const SUBSCRIPTION_FIELDS = gql`
  fragment SubscriptionFields on Subscription {
    id
    created_at
    status
    currentPeriodStart
    currentPeriodEnd
    trialStart
    trialEnd
    scheduledPeriod {
      id
      periodStart
      periodEnd
    }
    canceledAt
    cancelAtPeriodEnd
    nextBillingDate
    failedPaymentAttempts
    isActive
    isInTrial
    isPastDue
    daysUntilRenewal
    creditsTotal
    creditsUsed
    remainingCredits
    plan {
      id
      name
      amount
      isGlobal
      currency
      interval
      intervalCount
      sessionCount
      metadata
    }
  }
`;

/**
 * Todas las del miembro, también las cerradas: el fin de su último periodo en un
 * plan decide qué hará una asignación (`lib/subscriptions/assignment-outcome.ts`).
 * `originalEnd` es el fin que recupera un periodo recortado (Trim).
 */
export const LIST_USER_SUBSCRIPTIONS = gql`
  ${SUBSCRIPTION_FIELDS}
  query ListUserSubscriptions($userId: ID!) {
    listUserSubscriptions(userId: $userId) {
      success
      message
      subscriptions {
        ...SubscriptionFields
        closingReason
        periodCount
        periods {
          id
          periodStart
          periodEnd
          originalEnd
        }
      }
    }
  }
`;

export const GET_SUBSCRIPTION_HISTORY = gql`
  query GetSubscriptionHistory($subscriptionId: ID!) {
    getSubscriptionHistory(subscriptionId: $subscriptionId) {
      success
      message
      history {
        event
        actor
        detail
        timestamp
      }
    }
  }
`;

/**
 * El Entitlement del miembro: SOLO sus suscripciones vigentes. El back es la
 * autoridad sobre qué cuenta como vigente (ACTIVE/TRIALING con el periodo en
 * curso), así que el panel no lo deduce del status — una Suscripción Futura se
 * guarda ya como ACTIVE y NO está vigente. Ver ADR 0006.
 *
 * El campo singular `subscription` está deprecado en esta query y no se pide.
 */
export const GET_ACTIVE_SUBSCRIPTION = gql`
  ${SUBSCRIPTION_FIELDS}
  query GetActiveSubscription($userId: ID!) {
    getActiveSubscription(userId: $userId) {
      success
      message
      subscriptions {
        ...SubscriptionFields
      }
    }
  }
`;

/** Las Suscripciones Futuras: fuera del Entitlement, así que la anterior no las trae. */
export const GET_FUTURE_SUBSCRIPTIONS = gql`
  ${SUBSCRIPTION_FIELDS}
  query GetFutureSubscriptions($userId: ID!) {
    getFutureSubscriptions(userId: $userId) {
      success
      message
      subscriptions {
        ...SubscriptionFields
      }
    }
  }
`;

/** Añade un plan o lo renueva. El `code` 201 es una suscripción nueva; si no, siguió con una que ya había. */
export const CREATE_SUBSCRIPTION = gql`
  ${SUBSCRIPTION_FIELDS}
  mutation CreateSubscription($subscription: CreateSubscriptionInput!) {
    createSubscription(subscription: $subscription) {
      code
      success
      message
      subscription {
        ...SubscriptionFields
      }
    }
  }
`;

/**
 * Cambio de plan: explícito y nombrando la suscripción a migrar. Ya no se
 * infiere de un createSubscription "otro plan, inicio hoy" — esa ruta ahora
 * SIEMPRE añade. Ver ADR 0006.
 */
export const CHANGE_PLAN = gql`
  ${SUBSCRIPTION_FIELDS}
  mutation ChangePlan($input: ChangePlanInput!) {
    changePlan(input: $input) {
      success
      message
      subscription {
        ...SubscriptionFields
      }
    }
  }
`;

export const CANCEL_SUBSCRIPTION = gql`
  ${SUBSCRIPTION_FIELDS}
  mutation CancelSubscription($input: CancelSubscriptionInput!) {
    cancelSubscription(input: $input) {
      success
      message
      subscription {
        ...SubscriptionFields
      }
    }
  }
`;

/** Reanuda una pausada, con un periodo completo desde hoy. */
export const RESUME_SUBSCRIPTION = gql`
  mutation ResumeSubscription($subscriptionId: ID!) {
    resumeSubscription(subscriptionId: $subscriptionId) {
      success
      message
    }
  }
`;

/** Cancelación inmediata. También anula una Suscripción Futura. */
export const RADICAL_CANCEL_SUBSCRIPTION = gql`
  mutation RadicalCancelSubscription($input: RadicalCancelSubscriptionInput!) {
    radicalCancelSubscription(input: $input) {
      success
      message
    }
  }
`;

/** Anula una Renewal que aún no ha empezado. */
export const ANNUL_SCHEDULED_PERIOD = gql`
  mutation AnnulScheduledPeriod($subscriptionId: ID!) {
    annulScheduledPeriod(subscriptionId: $subscriptionId) {
      success
      message
    }
  }
`;

export const UNDO_SUBSCRIPTION_CANCELLATION = gql`
  mutation UndoSubscriptionCancellation($subscriptionId: ID!) {
    undoSubscriptionCancellation(subscriptionId: $subscriptionId) {
      success
      message
    }
  }
`;

export const APPLY_SUBSCRIPTION_CREDIT = gql`
  ${SUBSCRIPTION_FIELDS}
  mutation ApplySubscriptionCredit($subscriptionId: ID!, $amountInCents: Int!, $reason: String!) {
    applySubscriptionCredit(subscriptionId: $subscriptionId, amountInCents: $amountInCents, reason: $reason) {
      success
      message
      subscription {
        ...SubscriptionFields
      }
    }
  }
`;

export const ADMIN_OVERRIDE_SUBSCRIPTION = gql`
  ${SUBSCRIPTION_FIELDS}
  mutation AdminOverrideSubscription($input: AdminOverrideSubscriptionInput!) {
    adminOverrideSubscription(input: $input) {
      success
      message
      subscription {
        ...SubscriptionFields
      }
    }
  }
`;
