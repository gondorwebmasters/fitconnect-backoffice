"use client";

import Skeleton from "@mui/material/Skeleton";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { useLocale, useTranslations } from "next-intl";

import { Chart, useChart } from "@/components/chart";
import type { MonthAmount } from "@/lib/graphql/reports";

const INTL_LOCALE: Record<string, string> = { es: "es-ES", pt: "pt-PT" };

function formatEuros(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(value);
}

interface RevenueTrendChartProps {
  charged: MonthAmount[];
  estimated: MonthAmount[];
  loading?: boolean;
}

/** Lo cobrado y lo estimado de planes externos, superpuestos: nunca apilados ni sumados. */
export function RevenueTrendChart({ charged, estimated, loading }: RevenueTrendChartProps) {
  const t = useTranslations("dashboard.revenueTrendChart");
  const theme = useTheme();
  const locale = useLocale();
  const intlLocale = INTL_LOCALE[locale] ?? locale;

  // El back omite los meses sin importe y cada serie puede tener meses distintos.
  const months = Array.from(new Set([...charged, ...estimated].map((item) => item.month))).sort();

  const chargedMap = new Map(charged.map((item) => [item.month, item.amount]));
  const estimatedMap = new Map(estimated.map((item) => [item.month, item.amount]));

  const chartOptions = useChart({
    chart: { type: "area", stacked: false },
    colors: [theme.palette.primary.main, theme.palette.grey[500]],
    xaxis: { categories: months },
    tooltip: { y: { formatter: (value: number) => formatEuros(value, intlLocale) } },
    stroke: { width: 2, curve: "smooth", dashArray: [0, 5] },
    legend: { show: true },
    // Con un solo mes no hay línea que dibujar: sin marcador la gráfica queda vacía.
    markers: { size: months.length === 1 ? 5 : 0 },
  });

  if (loading) {
    return <Skeleton variant="rounded" height={220} />;
  }

  if (months.length === 0) {
    return (
      <Typography variant="body2" sx={{ py: 8, textAlign: "center", color: "text.disabled" }}>
        {t("empty")}
      </Typography>
    );
  }

  return (
    <Chart
      type="area"
      series={[
        { name: t("charged"), data: months.map((month) => chargedMap.get(month) ?? 0) },
        { name: t("estimated"), data: months.map((month) => estimatedMap.get(month) ?? 0) },
      ]}
      options={chartOptions}
      height={220}
    />
  );
}
