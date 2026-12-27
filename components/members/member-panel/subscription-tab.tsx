"use client";

import { useQuery } from "@apollo/client";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import { StatusChip } from "@/components/mui/status-chip";
import { LIST_PLANS } from "@/lib/graphql/plans";
import { GET_UPCOMING_REGISTRATIONS } from "@/lib/graphql/schedules";
import {
  GET_ACTIVE_SUBSCRIPTION,
  GET_FUTURE_SUBSCRIPTIONS,
  LIST_USER_SUBSCRIPTIONS,
} from "@/lib/graphql/subscriptions";
import type { Plan, Subscription, SubscriptionWithPeriods, User } from "@/lib/graphql/types";
import { adminSubscriptionActions } from "@/lib/subscriptions/admin-subscription-actions";
import { getContinuation, type Continuation } from "@/lib/subscriptions/future-subscriptions";
import { formatGymDay } from "@/lib/subscriptions/gym-day";
import { groupMemberSubscriptions } from "@/lib/subscriptions/member-subscriptions";
import { getSessionPackCounter } from "@/lib/subscriptions/session-pack";

import { AssignPlanDialog } from "./assign-plan-dialog";
import { SubscriptionActionDialog, type MemberSubscriptionAction } from "./subscription-action-dialog";
import { SUBSCRIPTION_STATUS_TONES } from "./subscription-shared";

/** Qué dice la tarjeta de la fecha en cada caso (ver `getContinuation`). */
const PERIOD_LINE = {
  renewed: { key: "renewedUntil", color: "success.dark" },
  continues: { key: "continuesOn", color: "success.dark" },
  ends: { key: "endsOn", color: "error.main" },
  renews: { key: "renewsOn", color: "text.secondary" },
} as const satisfies Record<Continuation["kind"], { key: string; color: string }>;

function continuationDate(next: Continuation, subscription: Subscription) {
  if (next.kind === "renewed") return next.until;
  if (next.kind === "continues") return next.on;
  return subscription.currentPeriodEnd;
}

function Line({ children, color = "text.secondary" }: { children: ReactNode; color?: string }) {
  return (
    <Typography variant="body2" sx={{ color }}>
      {children}
    </Typography>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        {title}
      </Typography>
      <Stack spacing={1.5}>{children}</Stack>
    </Box>
  );
}

/**
 * Las suscripciones del miembro y lo que un administrador puede hacer con cada
 * una: lo mismo que `member-subscriptions-section.tsx` de la app. Asignar, además,
 * se hace desde aquí, porque en el panel se parte del miembro y no del plan.
 */
export function SubscriptionTab({ member }: { member: User }) {
  const t = useTranslations("members.subscriptionTab");
  const statusLabel = useTranslations("members.assignPlan.statuses");
  const creditsLabel = useTranslations("members.assignPlan.labels");
  const [assigning, setAssigning] = useState(false);
  const [pending, setPending] = useState<{ action: MemberSubscriptionAction; subscription: Subscription } | null>(null);

  const variables = { userId: member.id };
  const active = useQuery<{ getActiveSubscription: { subscriptions: Subscription[] | null } }>(
    GET_ACTIVE_SUBSCRIPTION,
    { variables },
  );
  const future = useQuery<{ getFutureSubscriptions: { subscriptions: Subscription[] | null } }>(
    GET_FUTURE_SUBSCRIPTIONS,
    { variables },
  );
  // Si falla, el resto de la pestaña se muestra sin lo que solo trae ella.
  const all = useQuery<{ listUserSubscriptions: { subscriptions: SubscriptionWithPeriods[] | null } }>(
    LIST_USER_SUBSCRIPTIONS,
    { variables },
  );
  const registrations = useQuery<{
    getUserSchedules: { schedules: { id: string; users: { id: string }[] | null }[] | null };
  }>(GET_UPCOMING_REGISTRATIONS, { variables });
  const plans = useQuery<{ listPlans: { plans: Plan[] | null } }>(LIST_PLANS, {
    variables: { onlyActive: true, showGlobal: member.contextRole === "admin" },
  });

  if ((active.loading && !active.data) || (all.loading && !all.data)) {
    return <Skeleton variant="rounded" height={128} />;
  }

  const live = active.data?.getActiveSubscription?.subscriptions ?? [];
  const history = all.data?.listUserSubscriptions?.subscriptions ?? null;
  const { futures, lapsed } = groupMemberSubscriptions<Subscription, SubscriptionWithPeriods>({
    live,
    futures: future.data?.getFutureSubscriptions?.subscriptions ?? [],
    history: history ?? [],
  });
  const periodCounts = new Map(history?.map(({ id, periodCount }) => [id, periodCount]));
  const upcomingRegistrations = (registrations.data?.getUserSchedules?.schedules ?? []).filter((schedule) =>
    schedule.users?.some(({ id }) => id === member.id),
  ).length;

  // Lo que la app no enseña en ningún grupo (pausadas, con pagos pendientes,
  // canceladas por un administrador…): el panel es donde se consultan.
  const shown = new Set([...live, ...futures, ...lapsed].map(({ id }) => id));
  // Una futura anulada no llegó a dar acceso: no hay nada que consultar.
  const others = (history ?? []).filter(({ id, closingReason }) => !shown.has(id) && closingReason !== "annulled");

  const renderActions = (subscription: Subscription) => {
    const actions: MemberSubscriptionAction[] = [
      // También con el periodo vencido: reanudar da uno completo desde hoy.
      ...(subscription.status === "paused" ? (["resume"] as const) : []),
      ...adminSubscriptionActions(subscription),
    ];
    if (actions.length === 0) return null;
    return (
      <Stack direction="row" flexWrap="wrap" gap={1} sx={{ mt: 1.5 }}>
        {actions.map((action) => (
          <Button
            key={action}
            size="small"
            variant="soft"
            color={
              action === "undoCancel" || action === "resume"
                ? "primary"
                : action === "radicalCancel"
                  ? "error"
                  : "inherit"
            }
            onClick={() => setPending({ action, subscription })}
          >
            {t(`actions.${action}`)}
          </Button>
        ))}
      </Stack>
    );
  };

  const renderCredits = (subscription: Subscription) => {
    const credits = getSessionPackCounter(subscription);
    if (!credits) return null;
    return (
      <Line>
        {credits.total !== null
          ? creditsLabel("creditsOfTotal", { remaining: credits.remaining, total: credits.total })
          : creditsLabel("credits", { count: credits.remaining })}
      </Line>
    );
  };

  const renderCurrent = (subscription: Subscription, isFuture: boolean) => {
    const next = getContinuation(subscription, futures);
    const { key, color } = PERIOD_LINE[next.kind];
    const { scheduledPeriod } = subscription;
    // Una Suscripción Futura no ha empezado ningún periodo: no hay nada que contar.
    const periodCount = isFuture ? undefined : periodCounts.get(subscription.id);

    return (
      <Card key={subscription.id} variant="outlined" sx={{ p: 2 }}>
        <Typography variant="subtitle2">{subscription.plan.name}</Typography>
        {isFuture ? (
          <Line>{t("startsOn", { date: formatGymDay(subscription.currentPeriodStart) })}</Line>
        ) : (
          <Line color={color}>{t(key, { date: formatGymDay(continuationDate(next, subscription)) })}</Line>
        )}
        {scheduledPeriod ? (
          <Line>
            {t("scheduledPeriod", {
              from: formatGymDay(scheduledPeriod.periodStart),
              to: formatGymDay(scheduledPeriod.periodEnd),
            })}
          </Line>
        ) : null}
        {periodCount !== undefined ? <Line>{t("periodCount", { count: periodCount })}</Line> : null}
        {renderCredits(subscription)}
        {renderActions(subscription)}
      </Card>
    );
  };

  const renderClosed = (subscription: SubscriptionWithPeriods, withStatus: boolean) => (
    <Card key={subscription.id} variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" alignItems="flex-start" justifyContent="space-between" spacing={1}>
        <Typography variant="subtitle2">{subscription.plan.name}</Typography>
        {withStatus ? (
          <StatusChip
            tone={SUBSCRIPTION_STATUS_TONES[subscription.status] ?? "neutral"}
            label={statusLabel(subscription.status)}
          />
        ) : null}
      </Stack>
      <Line>
        {withStatus
          ? `${formatGymDay(subscription.currentPeriodStart) || "—"} – ${formatGymDay(subscription.currentPeriodEnd) || "—"}`
          : t("lapsedOn", { date: formatGymDay(subscription.currentPeriodEnd) })}
      </Line>
      <Line>{t("periodCount", { count: subscription.periodCount })}</Line>
      {withStatus ? renderActions(subscription) : null}
    </Card>
  );

  return (
    <Stack spacing={3}>
      <Box>
        <Button variant="contained" onClick={() => setAssigning(true)} disabled={!plans.data}>
          {t("assignPlan")}
        </Button>
      </Box>

      {live.length > 0 ? (
        <Group title={t("liveTitle")}>{live.map((subscription) => renderCurrent(subscription, false))}</Group>
      ) : (
        <Typography variant="body2" sx={{ color: "text.disabled" }}>
          {t("empty")}
        </Typography>
      )}
      {futures.length > 0 ? (
        <Group title={t("futureTitle")}>{futures.map((subscription) => renderCurrent(subscription, true))}</Group>
      ) : null}
      {lapsed.length > 0 ? (
        <Group title={t("lapsedTitle")}>{lapsed.map((subscription) => renderClosed(subscription, false))}</Group>
      ) : null}
      {others.length > 0 ? (
        <Group title={t("otherTitle")}>{others.map((subscription) => renderClosed(subscription, true))}</Group>
      ) : null}

      {assigning ? (
        <AssignPlanDialog
          member={member}
          plans={plans.data?.listPlans?.plans ?? []}
          onClose={() => setAssigning(false)}
        />
      ) : null}
      {pending ? (
        <SubscriptionActionDialog
          {...pending}
          live={live}
          history={history}
          upcomingRegistrations={upcomingRegistrations}
          onClose={() => setPending(null)}
        />
      ) : null}
    </Stack>
  );
}
