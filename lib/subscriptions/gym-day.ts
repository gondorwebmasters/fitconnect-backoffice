// Copia de `utils/gym-day.ts` de la app, para que asignar y gestionar suscripciones
// haga lo mismo en los dos sitios: lo que cambie aquí tiene que cambiar también allí.

/**
 * Calendar days as the back counts them. It compares subscription dates by day
 * in the time zone of the gyms, whatever the one of the browser: at midnight in
 * Madrid it is still the day before in the Canary Islands.
 */

/** Mirrors the back's `APP_TIME_ZONE`. */
const GYM_TIME_ZONE = "Europe/Madrid";

/** A calendar day, `YYYY-MM-DD`. Two of them compare as plain strings. */
export type GymDay = string;

const DAY_MS = 24 * 60 * 60 * 1000;

const inGymTimeZone = new Intl.DateTimeFormat("en-US", {
  timeZone: GYM_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The day an instant falls on at the gym. */
export const gymDay = (instant: string | Date): GymDay => {
  const [month, day, year] = inGymTimeZone.format(new Date(instant)).split("/");
  return `${year}-${month}-${day}`;
};

export const daysBetween = (from: GymDay, to: GymDay): number => (Date.parse(to) - Date.parse(from)) / DAY_MS;

/**
 * The day a full period starting on `start` ends. Like the back, a day missing
 * from the target month spills over into the next one (31 Jan + 1 month = 3 Mar).
 */
export const addPeriod = (start: GymDay, plan: { interval: string; intervalCount?: number | null }): GymDay => {
  const count = plan.intervalCount ?? 1;
  const date = new Date(start);

  if (plan.interval === "day") date.setUTCDate(date.getUTCDate() + count);
  else if (plan.interval === "week") date.setUTCDate(date.getUTCDate() + count * 7);
  else if (plan.interval === "year") date.setUTCFullYear(date.getUTCFullYear() + count);
  else date.setUTCMonth(date.getUTCMonth() + count);

  return date.toISOString().slice(0, 10);
};

/** dd/mm/yyyy at the gym, or '' for a missing / invalid value. */
export const formatGymDay = (value: GymDay | Date | null | undefined): string => {
  if (!value || Number.isNaN(new Date(value).getTime())) return "";
  return gymDay(value).split("-").reverse().join("/");
};
