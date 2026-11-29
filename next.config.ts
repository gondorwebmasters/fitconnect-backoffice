import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Genera .next/standalone con un server.js mínimo y solo las deps que se usan:
  // menos memoria en runtime y una imagen de Docker mucho más pequeña.
  output: "standalone",
};

export default withNextIntl(nextConfig);
