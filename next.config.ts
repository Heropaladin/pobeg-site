import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* Не тащим в деплой-пакет (node-file-tracing) мусор и тяжёлые артефакты,
     которые не нужны в рантайме: тестовые скриншоты, вставленные картинки,
     skills, TypeScript-компилятор и WASM-версии движков Prisma/sharp
     (в проде работает бинарный движок и glibc-сборки).
     Без этого пакет вырастал до ~83 МБ tar.gz и деплой падал. */
  outputFileTracingExcludes: {
    "*": [
      "./tool-results/**",
      "./skills/**",
      "./tests/**",
      "./download/**",
      "./examples/**",
      "./scripts/**",
      "./mini-services/**",
      "./upload/pasted_image_*",
      "./node_modules/typescript/**",
      "./node_modules/@img/sharp-libvips-linuxmusl-x64/**",
      "./node_modules/@img/sharp-linuxmusl-x64/**",
      "./node_modules/@prisma/client/runtime/query_compiler_bg.*",
    ],
  },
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
