import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* Корень проекта на этапе сборки: используется в src/lib/db.ts, чтобы
     находить SQLite-базу в деплой-среде при любом рабочем каталоге. */
  env: {
    NEXT_PROJECT_ROOT: process.cwd(),
  },
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
};

export default nextConfig;
