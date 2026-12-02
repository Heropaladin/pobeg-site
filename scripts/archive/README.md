# Архив эпохи SQLite (ноябрь 2026)

Одноразовые скрипты миграции/восстановления данных до перехода на Supabase
PostgreSQL. НЕ запускаются рантаймом приложения. Сохранены для истории:

- migrate-sqlite-to-pg.mjs — разовый перенос db/custom.db → Supabase (выполнен 02.12)
- restore-lost-data.ts — восстановление данных после потери 30.11 (выполнен)
- pull-prod-backup.sh + recovery-overlay.mjs — демон-бэкапов SQLite-эры (демонтирован)
- inspect-dbs.ts, export-units-1-3.ts, cleanup-merge-test.ts, final-check.ts —
  диагностика/разовые выгрузки с захардкоженными file:-путями (с postgres-провайдером
  Prisma не запустятся — источник данных удалён)

Живые данные: Supabase PostgreSQL (.env: DATABASE_URL / DIRECT_URL).
Последний локальный снимок до миграции: db/custom.db + db/backups/.
