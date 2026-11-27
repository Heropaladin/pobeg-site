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
      "./upload/**",
      // Исходники и конфиги в рантайме standalone не нужны (компилируются в .next/server):
      // без этого пакет вырастал ещё на ~2.5 МБ.
      "./src/**",
      "./prisma/**",
      "./components.json",
      "./eslint.config.mjs",
      "./next.config.ts",
      "./postcss.config.mjs",
      "./tailwind.config.ts",
      "./tsconfig.json",
      "./tsconfig.tsbuildinfo",
      "./bun.lock",
      "./qid.mjs",
      "./set-wish.mjs",
      "./dev.log",
      "./server.log",
      "./node_modules/typescript/**",
      "./node_modules/@img/sharp-libvips-linuxmusl-x64/**",
      "./node_modules/@img/sharp-linuxmusl-x64/**",
      "./node_modules/@prisma/client/runtime/query_compiler_bg.*",
      /* sharp + libvips (~17 МБ распакованных бинарников) — самые тяжёлые
         элементы пакета. Используются только для опционального ужания аватарок
         в /api/avatar/upload, где вокруг import('sharp') стоит try/catch:
         без sharp картинка сохраняется как есть (кроп/сжатие клиент уже делает
         сам). Деплой падал по размеру — выносим sharp из рантайм-пакета. */
      "./node_modules/sharp/**",
      "./node_modules/@img/**",
      "./node_modules/@img",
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
