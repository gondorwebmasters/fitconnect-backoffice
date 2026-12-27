"use client";

import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTranslations } from "next-intl";

import { Iconify } from "@/components/iconify";
import { Button } from "@/components/ui/button";

/** Sin datos del reporte no se sabe cuánto es: se dice, en vez de pintar ceros. */
export function ReportLoadError({ onRetry }: { onRetry: () => Promise<unknown> }) {
  const t = useTranslations("reports.loadError");

  return (
    <Stack role="alert" alignItems="center" spacing={1.5} sx={{ py: 6, textAlign: "center" }}>
      <Iconify icon="solar:danger-triangle-bold" width={24} sx={{ color: "warning.main" }} />
      <Typography variant="body2" sx={{ color: "text.secondary" }}>
        {t("message")}
      </Typography>
      {/* Si vuelve a fallar, el error ya llega por el estado de la query. */}
      <Button size="sm" onClick={() => void onRetry().catch(() => undefined)}>
        {t("retry")}
      </Button>
    </Stack>
  );
}
