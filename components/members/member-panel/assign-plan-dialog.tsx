"use client";

import { useMutation, useQuery } from "@apollo/client";
import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import Radio from "@mui/material/Radio";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";

import { useSession } from "@/components/layout/session-provider";
import { StatusChip } from "@/components/mui/status-chip";
import { Avatar } from "@/components/ui/avatar";
import { DatePicker } from "@/components/ui/date-picker";
import { useToast } from "@/components/ui/toast";
import { formatCents, fullName, planPriceCents } from "@/lib/format";
import {
  CHANGE_PLAN,
  CREATE_SUBSCRIPTION,
  GET_ACTIVE_SUBSCRIPTION,
  GET_FUTURE_SUBSCRIPTIONS,
  LIST_USER_SUBSCRIPTIONS,
} from "@/lib/graphql/subscriptions";
import type { BasicResponse, Plan, Subscription, SubscriptionWithPeriods, User } from "@/lib/graphql/types";
import { hasAllPermissions, MANAGE_PLANS } from "@/lib/permissions";
import {
  anticipateAssignment,
  getKnownScheduled,
  getStartDateToSend,
  getTrimKey,
  isDateRefusal,
  proposeStart,
} from "@/lib/subscriptions/assignment-outcome";
import { assignmentErrorKey } from "@/lib/subscriptions/back-errors";
import { getAccessEnd, getContinuingFuture } from "@/lib/subscriptions/future-subscriptions";
import { formatGymDay, gymDay, type GymDay } from "@/lib/subscriptions/gym-day";
import { getSessionPackCounter } from "@/lib/subscriptions/session-pack";
import {
  collidesWithLivePlan,
  getAvailableIntents,
  getDefaultIntent,
  getMigratableSubscriptions,
  type SubscriptionIntent,
} from "@/lib/subscriptions/subscription-intent";

import { SUBSCRIPTION_QUERIES, SUBSCRIPTION_STATUS_TONES } from "./subscription-shared";

const INTENT_COLOR = { add: "success", changePlan: "warning" } as const;

const formatDate = (value?: string | null) => formatGymDay(value) || "—";

function planLabel(plan: Plan): string {
  return `${plan.name} · ${formatCents(planPriceCents(plan), plan.currency)}`;
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <Typography variant="subtitle2" sx={{ mb: 1 }}>
      {children}
    </Typography>
  );
}

function SubscriptionDates({ start, end }: { start?: string | null; end?: string | null }) {
  const t = useTranslations("members.assignPlan.labels");
  return (
    <Stack direction="row" spacing={3} sx={{ mt: 0.5 }}>
      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        {t("start")} {formatDate(start)}
      </Typography>
      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        {t("end")} {formatDate(end)}
      </Typography>
    </Stack>
  );
}

/**
 * Asignar un plan a un miembro: el mismo flujo que `confirm-assignment-modal.tsx`
 * de la app. Allí se llega desde el plan y se elige al miembro; aquí se llega
 * desde la ficha del miembro y se elige el plan. Todo lo demás es igual.
 *
 * El administrador **declara** si añade o cambia de plan, y cada intento tiene su
 * ruta (`createSubscription` / `changePlan`). Al añadir, la fecha decide si se
 * renueva, se recorta o se crea otra suscripción (ADR 0007 del back): aquí solo
 * se anticipa, y el back es quien decide.
 */
export function AssignPlanDialog({ member, plans, onClose }: { member: User; plans: Plan[]; onClose: () => void }) {
  const t = useTranslations("members.assignPlan");
  const toast = useToast();
  const { user } = useSession();
  // El que exige el back para dar acceso con un plan que la plataforma no cobra.
  const canManagePlans = hasAllPermissions(user?.permissions, MANAGE_PLANS);

  const [planId, setPlanId] = useState("");
  const [chosenIntent, setChosenIntent] = useState<SubscriptionIntent | null>(null);
  /** La fecha que ha elegido el administrador; hasta entonces manda la propuesta. */
  const [chosenStart, setChosenStart] = useState<GymDay | null>(null);
  const [chosenSubscription, setChosenSubscription] = useState<string | null>(null);
  /** El aviso de **Trim** que ha aceptado el administrador (ver `getTrimKey`). */
  const [acceptedTrim, setAcceptedTrim] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const query = { variables: { userId: member.id }, fetchPolicy: "network-only" as const };
  const active = useQuery<{ getActiveSubscription: { subscriptions: Subscription[] | null } }>(
    GET_ACTIVE_SUBSCRIPTION,
    query,
  );
  const future = useQuery<{ getFutureSubscriptions: { subscriptions: Subscription[] | null } }>(
    GET_FUTURE_SUBSCRIPTIONS,
    query,
  );
  const all = useQuery<{ listUserSubscriptions: { subscriptions: SubscriptionWithPeriods[] | null } }>(
    LIST_USER_SUBSCRIPTIONS,
    query,
  );

  const refetchOptions = { refetchQueries: SUBSCRIPTION_QUERIES };
  const [createSubscription] = useMutation<{ createSubscription: BasicResponse }>(CREATE_SUBSCRIPTION, refetchOptions);
  const [changePlan] = useMutation<{ changePlan: BasicResponse }>(CHANGE_PLAN, refetchOptions);

  const plan = plans.find(({ id }) => id === planId) ?? null;
  const live = active.data?.getActiveSubscription?.subscriptions ?? [];
  const futures = future.data?.getFutureSubscriptions?.subscriptions ?? [];
  // Null si no se ha podido leer: no se anticipa nada, pero se puede asignar.
  const history = all.data?.listUserSubscriptions?.subscriptions ?? null;
  const loading = active.loading || all.loading;

  // Migrar una suscripción a su propio plan lo rechaza siempre el back: no se ofrece.
  const migratable = plan ? getMigratableSubscriptions({ planId: plan.id, live }) : [];
  const intents = getAvailableIntents({ migratableCount: migratable.length });
  const intent = chosenIntent && intents.includes(chosenIntent) ? chosenIntent : getDefaultIntent(intents);
  const isChangingPlan = intent === "changePlan";
  // Con una sola suscripción migrable no hay nada que elegir.
  const subscriptionToChange =
    migratable.find(({ id }) => id === chosenSubscription)?.id ?? (migratable.length === 1 ? migratable[0].id : null);

  // Sin memo: el mismo día elegido significa otra cosa al pasar la medianoche.
  const today = gymDay(new Date());
  const start = chosenStart ?? (plan && history ? proposeStart({ plan, history, canManagePlans }) : null) ?? today;

  /** Lo que hará el back con esta fecha; null si no se añade o no se sabe. */
  const outcome =
    plan && history && intent === "add" ? anticipateAssignment({ plan, start, history, canManagePlans }) : null;
  const trim = outcome?.kind === "trim" ? outcome : null;
  const trimKey = plan ? getTrimKey({ planId: plan.id, userId: member.id, outcome }) : null;
  const isTrimAccepted = !!trimKey && acceptedTrim === trimKey;

  // El error es del intento anterior: al cambiar algo deja de venir a cuento.
  useEffect(() => {
    setError(null);
  }, [planId, intent, chosenStart, subscriptionToChange]);

  // Otro aviso es otra decisión: volver después a la misma fecha no la recupera.
  useEffect(() => {
    setAcceptedTrim(null);
  }, [trimKey]);

  /** Sin historial, lo programado se lee de las vigentes y las futuras. */
  const knownScheduled = plan && !history && intent === "add" ? getKnownScheduled(plan.id, live, futures) : null;

  const rejection =
    outcome?.kind === "rejected"
      ? outcome
      : intent === "add" && !canManagePlans && plan?.amount === 0
        ? ({ reason: "needsPermission", periodEnd: null } as const)
        : null;

  /** Lo que ya estaba programado a este plan y dejará de estarlo. */
  const replaces = rejection || outcome?.kind === "rejected" ? null : (outcome?.replaces ?? knownScheduled);

  const isRenewal = outcome?.kind === "renewal";
  const newOutcome = outcome?.kind === "new" ? outcome : null;
  const isBackdate = start < today && (!outcome || !!newOutcome);

  // El back lo rechazaría con USER_ALREADY_ACTIVE_IN_PLAN: mejor no ofrecerlo.
  const alreadyLiveInPlan =
    !!plan && isChangingPlan && collidesWithLivePlan({ planId: plan.id, live, subscriptionToChange });

  const canSubmit =
    !!plan &&
    !!intent &&
    !loading &&
    !rejection &&
    (!trim || isTrimAccepted) &&
    !alreadyLiveInPlan &&
    (!isChangingPlan || !!subscriptionToChange);

  /** Otro plan es otra asignación: nada de lo elegido para el anterior vale. */
  const selectPlan = (id: string) => {
    setPlanId(id);
    setChosenIntent(null);
    setChosenStart(null);
    setChosenSubscription(null);
  };

  const close = () => {
    if (!submitting) onClose();
  };

  const submit = async () => {
    if (!plan || !canSubmit) return;
    setSubmitting(true);
    setError(null);

    try {
      let successKey: "add" | "changePlan" | "renewed" | "trimmed" | "replaced" = isChangingPlan ? "changePlan" : "add";
      let response: BasicResponse | undefined;

      if (isChangingPlan) {
        const { data } = await changePlan({
          variables: { input: { subscriptionId: subscriptionToChange, newPlanId: plan.id } },
        });
        response = data?.changePlan;
      } else {
        const { data } = await createSubscription({
          variables: {
            subscription: {
              planId: plan.id,
              userId: member.id,
              startDate: getStartDateToSend({ plan, start, today }),
              ...(trim && { confirmTrim: true }),
            },
          },
        });
        response = data?.createSubscription;
        // 201 es una suscripción nueva; si no, siguió con una que ya había.
        if (trim) successKey = "trimmed";
        else if (replaces) successKey = "replaced";
        else if (response?.code !== "201" && isRenewal) successKey = "renewed";
      }

      if (!response?.success) throw new Error(response?.message);
      toast(t(`success.${successKey}`, { date: formatDate(start) }));
      onClose();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      // Se anticipó otra cosa: lo que se leyó del miembro ya no vale. Se vuelve a
      // leer y decide el administrador; nunca se reintenta por él.
      const isOutdated = !!outcome && isDateRefusal(message);
      if (isOutdated) {
        setAcceptedTrim(null);
        await Promise.allSettled([active.refetch(), future.refetch(), all.refetch()]);
      }
      setError(t(`errors.${isOutdated ? "outdated" : assignmentErrorKey(message)}`));
      setSubmitting(false);
    }
  };

  const listed = isChangingPlan ? migratable : live;
  const submitLabel = isChangingPlan ? "changePlan" : isRenewal ? "renew" : trim ? "trim" : "addPlan";

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={close}>
      <DialogTitle sx={{ pb: 1 }}>
        {t("header.title")}
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          {t("header.subtitle")}
        </Typography>
      </DialogTitle>

      <DialogContent dividers sx={{ pt: 2.5 }}>
        <Stack spacing={2.5}>
          <Stack direction="row" alignItems="center" spacing={1.5}>
            <Avatar name={fullName(member)} url={member.pictureUrl?.url} />
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="subtitle2" noWrap>
                {fullName(member)}
              </Typography>
              <Typography variant="caption" noWrap sx={{ color: "text.secondary", display: "block" }}>
                {member.email}
              </Typography>
            </Box>
          </Stack>

          <Autocomplete
            fullWidth
            options={plans}
            value={plan}
            disabled={submitting}
            onChange={(_event, value) => selectPlan(value?.id ?? "")}
            getOptionLabel={planLabel}
            getOptionKey={(option) => option.id}
            isOptionEqualToValue={(option, value) => option.id === value.id}
            renderInput={(params) => (
              <TextField {...params} label={t("labels.plan")} placeholder={t("labels.selectPlan")} />
            )}
          />

          {plan ? (
            <Card variant="outlined" sx={{ p: 2, borderColor: "primary.main" }}>
              <Stack direction="row" alignItems="baseline" justifyContent="space-between" spacing={2}>
                <Typography variant="subtitle1">{plan.name}</Typography>
                <Typography variant="h6" sx={{ color: "primary.main", whiteSpace: "nowrap" }}>
                  {formatCents(planPriceCents(plan), plan.currency)}
                  <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>
                    {" / "}
                    {(plan.intervalCount ?? 1) > 1 ? `${plan.intervalCount} × ` : ""}
                    {t(`labels.${plan.interval}`)}
                  </Typography>
                </Typography>
              </Stack>
              {plan.features?.length ? (
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  {plan.features.join(" • ")}
                </Typography>
              ) : null}
            </Card>
          ) : null}

          {loading ? (
            <Skeleton variant="rounded" height={96} aria-label={t("labels.loadingActiveSubscriptions")} />
          ) : (
            <>
              {/* Intento declarado: el back ya no lo deduce (ADR 0006) */}
              {plan ? (
                <Box role="radiogroup" aria-label={t("intent.question")}>
                  <SectionLabel>{t("intent.question")}</SectionLabel>
                  <Stack spacing={1}>
                    {intents.map((option) => (
                      <Card
                        key={option}
                        variant="outlined"
                        sx={{ borderColor: intent === option ? `${INTENT_COLOR[option]}.main` : "divider" }}
                      >
                        <CardActionArea
                          role="radio"
                          aria-checked={intent === option}
                          disabled={submitting}
                          onClick={() => setChosenIntent(option)}
                          sx={{ p: 1.5, display: "flex", justifyContent: "flex-start", gap: 1 }}
                        >
                          <Radio
                            checked={intent === option}
                            color={INTENT_COLOR[option]}
                            size="small"
                            tabIndex={-1}
                            aria-hidden
                            sx={{ p: 0.5, pointerEvents: "none" }}
                          />
                          <Box>
                            <Typography variant="subtitle2">{t(`intent.${option}.title`)}</Typography>
                            <Typography variant="caption" sx={{ color: "text.secondary" }}>
                              {t(`intent.${option}.description`)}
                            </Typography>
                          </Box>
                        </CardActionArea>
                      </Card>
                    ))}
                  </Stack>
                </Box>
              ) : null}

              {/* El Entitlement del miembro; al cambiar de plan, cuál se migra */}
              {listed.length > 0 ? (
                <Box>
                  <SectionLabel>
                    {isChangingPlan
                      ? t("labels.subscriptionToChange")
                      : live.length === 1
                        ? t("labels.activeSubscriptionSingular")
                        : t("labels.activeSubscriptionPlural")}
                  </SectionLabel>
                  <Stack spacing={1}>
                    {listed.map((subscription) => {
                      const credits = getSessionPackCounter(subscription);
                      const continuesWith = getContinuingFuture(subscription, futures);
                      const isSelected = isChangingPlan && subscriptionToChange === subscription.id;
                      return (
                        <Card
                          key={subscription.id}
                          variant="outlined"
                          sx={{ borderColor: isSelected ? "warning.main" : "divider" }}
                        >
                          <CardActionArea
                            disabled={!isChangingPlan || submitting}
                            role={isChangingPlan ? "radio" : undefined}
                            aria-checked={isChangingPlan ? isSelected : undefined}
                            onClick={() => setChosenSubscription(subscription.id)}
                            sx={{ p: 1.5 }}
                          >
                            <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                              <Typography variant="subtitle2" noWrap>
                                {subscription.plan.name}
                              </Typography>
                              <StatusChip
                                tone={SUBSCRIPTION_STATUS_TONES[subscription.status] ?? "neutral"}
                                label={t(`statuses.${subscription.status}`)}
                              />
                            </Stack>
                            <SubscriptionDates
                              start={
                                subscription.currentPeriodStart ?? subscription.trialStart ?? subscription.created_at
                              }
                              end={getAccessEnd(subscription) ?? subscription.trialEnd ?? subscription.nextBillingDate}
                            />
                            {/* Deja de renovar porque la futura del mismo plan la releva */}
                            {continuesWith ? (
                              <Typography variant="caption" sx={{ color: "success.dark", display: "block" }}>
                                {t("future.continuesOn", { date: formatDate(continuesWith.currentPeriodStart) })}
                              </Typography>
                            ) : null}
                            {/* Los créditos son de esta suscripción, no del miembro */}
                            {credits ? (
                              <Typography variant="caption" sx={{ color: "primary.main", display: "block" }}>
                                {credits.total !== null
                                  ? t("labels.creditsOfTotal", { remaining: credits.remaining, total: credits.total })
                                  : t("labels.credits", { count: credits.remaining })}
                              </Typography>
                            ) : null}
                          </CardActionArea>
                        </Card>
                      );
                    })}
                  </Stack>
                </Box>
              ) : null}

              {/* Las futuras: fuera del Entitlement, nunca se migran */}
              {futures.length > 0 ? (
                <Box>
                  <SectionLabel>{t("future.title")}</SectionLabel>
                  <Stack spacing={1}>
                    {futures.map((subscription) => (
                      <Card key={subscription.id} variant="outlined" sx={{ p: 1.5 }}>
                        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                          <Typography variant="subtitle2" noWrap>
                            {subscription.plan.name}
                          </Typography>
                          <StatusChip tone="neutral" label={t("future.scheduled")} />
                        </Stack>
                        <SubscriptionDates
                          start={subscription.currentPeriodStart ?? subscription.trialStart}
                          end={subscription.currentPeriodEnd ?? subscription.trialEnd}
                        />
                      </Card>
                    ))}
                  </Stack>
                </Box>
              ) : null}

              {/* La fecha es del alta: un cambio de plan surte efecto ahora */}
              {plan && intent === "add" ? (
                <Box>
                  <DatePicker value={start} onChange={setChosenStart} placeholder={t("labels.startsOn")} />
                  {isBackdate ? (
                    <Typography variant="caption" sx={{ color: "warning.dark", display: "block", mt: 1 }}>
                      {t("backdate", { date: formatDate(start) })}
                    </Typography>
                  ) : null}
                </Box>
              ) : null}

              {/* Cambiar de plan sin elegir cuál no es una petición completa */}
              {isChangingPlan && !subscriptionToChange ? (
                <Alert severity="info">{t("intent.changePlan.pickOne")}</Alert>
              ) : null}

              {/* Dos vigentes al mismo plan nunca conviven (ADR 0006, decisión 7) */}
              {alreadyLiveInPlan ? <Alert severity="error">{t("intent.alreadyLiveInPlan")}</Alert> : null}

              {/* Lo que pasará con la fecha elegida: solo se anticipa, decide el back */}
              {rejection ? (
                <Alert severity="error">
                  {t(`outcome.rejected.${rejection.reason}`, { date: formatDate(rejection.periodEnd) })}
                </Alert>
              ) : null}

              {isRenewal ? (
                <Alert severity="success">{t("outcome.renewal", { date: formatDate(outcome.start) })}</Alert>
              ) : null}

              {newOutcome?.gap ? (
                <Alert severity="warning">
                  {t("outcome.gap", {
                    count: newOutcome.gap.days,
                    from: formatDate(newOutcome.gap.from),
                    to: formatDate(newOutcome.start),
                  })}{" "}
                  {replaces?.kind !== "futureSubscription" ? t("outcome.createsNew") : null}
                </Alert>
              ) : null}

              {/* Un Trim quita días al miembro: se aplica solo si se acepta este aviso */}
              {trim ? (
                <Alert severity="error">
                  <Stack spacing={0.5}>
                    <span>
                      {t("outcome.trim.dates", { from: formatDate(trim.currentEnd), to: formatDate(trim.start) })}
                    </span>
                    {trim.trimmedEnd ? (
                      <span>{t("outcome.trim.alreadyTrimmed", { date: formatDate(trim.trimmedEnd) })}</span>
                    ) : null}
                    <strong>{t("outcome.trim.daysLost", { count: trim.daysLost })}</strong>
                    {trim.creditsLost !== null ? (
                      <strong>{t("outcome.trim.creditsLost", { count: trim.creditsLost })}</strong>
                    ) : null}
                    {trim.immediate ? <strong>{t("outcome.trim.immediate")}</strong> : null}
                  </Stack>
                  <FormControlLabel
                    sx={{ mt: 1 }}
                    disabled={submitting}
                    control={
                      <Checkbox
                        size="small"
                        color="error"
                        checked={isTrimAccepted}
                        onChange={(event) => setAcceptedTrim(event.target.checked ? trimKey : null)}
                      />
                    }
                    label={<Typography variant="body2">{t("outcome.trim.accept")}</Typography>}
                  />
                </Alert>
              ) : null}

              {/* Como mucho una cosa programada por plan: el back sustituye la que hay */}
              {replaces ? (
                <Alert severity="warning">
                  {t(`outcome.replaces.${replaces.kind}`, { from: formatDate(replaces.start), to: formatDate(start) })}
                </Alert>
              ) : null}

              {/* Sin historial no se sabe si la fecha cabe, ni si hay algo más programado */}
              {plan && !history && intent === "add" && !rejection ? (
                <Alert severity="warning">
                  {t("outcome.unknown")} {!replaces ? t("outcome.unknownScheduled") : null}
                </Alert>
              ) : null}
            </>
          )}
        </Stack>
      </DialogContent>

      {/* Fuera del área con scroll: tiene que verse junto al botón que ha fallado. */}
      {error ? (
        <Alert severity="error" variant="filled" sx={{ mx: 3, mt: 2 }}>
          {error}
        </Alert>
      ) : null}

      <DialogActions>
        <Button variant="outlined" color="inherit" onClick={close} disabled={submitting}>
          {t("buttons.back")}
        </Button>
        <Button
          variant="contained"
          color={trim ? "error" : isChangingPlan ? "warning" : "primary"}
          onClick={submit}
          loading={submitting}
          disabled={!canSubmit}
        >
          {t(`buttons.${submitLabel}`)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
