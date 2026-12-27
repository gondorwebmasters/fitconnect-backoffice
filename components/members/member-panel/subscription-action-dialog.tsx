"use client";

import { useMutation } from "@apollo/client";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useToast } from "@/components/ui/toast";
import {
  ANNUL_SCHEDULED_PERIOD,
  CANCEL_SUBSCRIPTION,
  RADICAL_CANCEL_SUBSCRIPTION,
  RESUME_SUBSCRIPTION,
  UNDO_SUBSCRIPTION_CANCELLATION,
} from "@/lib/graphql/subscriptions";
import type { BasicResponse, Subscription, SubscriptionWithPeriods } from "@/lib/graphql/types";
import type { AdminSubscriptionAction } from "@/lib/subscriptions/admin-subscription-actions";
import { managementErrorKey } from "@/lib/subscriptions/back-errors";
import { getRecoveredEnd } from "@/lib/subscriptions/future-subscriptions";
import { addPeriod, formatGymDay, gymDay } from "@/lib/subscriptions/gym-day";

import { SUBSCRIPTION_QUERIES } from "./subscription-shared";

/** Las de la app y reanudar, que solo está aquí: la app no enseña las pausadas. */
export type MemberSubscriptionAction = AdminSubscriptionAction | "resume";

/** Bloque de textos de cada acción. */
const COPY = {
  cancel: "deferred",
  radicalCancel: "radical",
  annul: "annul",
  annulScheduledPeriod: "annulScheduledPeriod",
  undoCancel: "undo",
  resume: "resume",
} as const satisfies Record<MemberSubscriptionAction, string>;

type Reply = Pick<BasicResponse, "success" | "message">;

/**
 * Confirmación de cada acción de un administrador sobre una suscripción: las
 * mismas, con los mismos avisos, que `member-subscriptions-section.tsx` de la app.
 */
export function SubscriptionActionDialog({
  action,
  subscription,
  live,
  history,
  upcomingRegistrations,
  onClose,
}: {
  action: MemberSubscriptionAction;
  subscription: Subscription;
  live: Subscription[];
  /** Null si no se ha podido leer, que no es lo mismo que no tener ninguna. */
  history: SubscriptionWithPeriods[] | null;
  upcomingRegistrations: number;
  onClose: () => void;
}) {
  const t = useTranslations("members.subscriptionTab");
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const options = { refetchQueries: SUBSCRIPTION_QUERIES };
  const [cancel] = useMutation<{ cancelSubscription: Reply }>(CANCEL_SUBSCRIPTION, options);
  const [radicalCancel] = useMutation<{ radicalCancelSubscription: Reply }>(RADICAL_CANCEL_SUBSCRIPTION, options);
  const [annulScheduled] = useMutation<{ annulScheduledPeriod: Reply }>(ANNUL_SCHEDULED_PERIOD, options);
  const [undo] = useMutation<{ undoSubscriptionCancellation: Reply }>(UNDO_SUBSCRIPTION_CANCELLATION, options);

  const [resume] = useMutation<{ resumeSubscription: Reply }>(RESUME_SUBSCRIPTION, options);

  const { id: subscriptionId, plan, scheduledPeriod } = subscription;
  const copy = COPY[action];
  const asksReason = action === "cancel" || action === "radicalCancel" || action === "annul";
  const needsReason = action === "radicalCancel" || action === "annul";
  const trimmedReason = reason.trim();

  const period = {
    from: formatGymDay(scheduledPeriod?.periodStart),
    to: formatGymDay(scheduledPeriod?.periodEnd),
  };
  const recoveredEnd = history ? getRecoveredEnd(plan.id, history) : null;

  const notes: string[] = [];
  if (action === "cancel" && scheduledPeriod && new Date(scheduledPeriod.periodStart) > new Date()) {
    notes.push(t("deferred.annulsScheduled", period));
  }
  // La cancelación no toca las inscripciones: hay que decir cuántas quedan.
  if (action === "radicalCancel" && upcomingRegistrations > 0) {
    notes.push(t("radical.registrations", { count: upcomingRegistrations }));
  }
  // El bono siguiente había recortado al vigente, que recupera su fin.
  if (action === "annul") {
    if (recoveredEnd) notes.push(t("annul.recoversEnd", { date: formatGymDay(recoveredEnd) }));
    else if (!history && live.some((held) => held.plan.id === plan.id)) notes.push(t("annul.mayRecoverEnd"));
  }

  const message =
    action === "annulScheduledPeriod"
      ? t(`annulScheduledPeriod.${!history ? "messageUnknownEnd" : recoveredEnd ? "messageTrimmed" : "message"}`, {
          plan: plan.name,
          ...period,
          end: formatGymDay(recoveredEnd),
        })
      : action === "resume"
        ? t("resume.message", { plan: plan.name, date: formatGymDay(addPeriod(gymDay(new Date()), plan)) })
        : t(`${COPY[action]}.message`, { plan: plan.name });

  const send = async (): Promise<Reply | undefined> => {
    switch (action) {
      case "cancel": {
        const input = { subscriptionId, cancellationReason: trimmedReason || undefined };
        return (await cancel({ variables: { input } })).data?.cancelSubscription;
      }
      case "radicalCancel":
      case "annul": {
        const input = { subscriptionId, reason: trimmedReason };
        return (await radicalCancel({ variables: { input } })).data?.radicalCancelSubscription;
      }
      case "annulScheduledPeriod":
        return (await annulScheduled({ variables: { subscriptionId } })).data?.annulScheduledPeriod;
      case "resume":
        return (await resume({ variables: { subscriptionId } })).data?.resumeSubscription;
      case "undoCancel":
        return (await undo({ variables: { subscriptionId } })).data?.undoSubscriptionCancellation;
    }
  };

  const confirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const reply = await send();
      if (!reply?.success) throw new Error(reply?.message);
      toast(t(`${copy}.success`));
      onClose();
    } catch (caught) {
      setError(t(`errors.${managementErrorKey(caught instanceof Error ? caught.message : "")}`));
      setSubmitting(false);
    }
  };

  const close = () => {
    if (!submitting) onClose();
  };

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={close}>
      <DialogTitle sx={{ pb: 1 }}>{t(`${copy}.title`)}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {notes.map((note) => (
            <Alert key={note} severity="warning">
              {note}
            </Alert>
          ))}
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            {message}
          </Typography>
          {asksReason ? (
            <TextField
              autoFocus
              fullWidth
              multiline
              label={t("reason")}
              required={needsReason}
              disabled={submitting}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          ) : null}
          {error ? <Alert severity="error">{error}</Alert> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" color="inherit" onClick={close} disabled={submitting}>
          {t("back")}
        </Button>
        <Button
          variant="contained"
          color={action === "undoCancel" || action === "resume" ? "primary" : "error"}
          onClick={confirm}
          loading={submitting}
          disabled={needsReason && !trimmedReason}
        >
          {t(`${copy}.confirm`)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
