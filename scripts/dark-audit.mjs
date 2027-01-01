#!/usr/bin/env node
/**
 * Поиск «вырвезглазных» классов в ночной теме: собираем все bg-/text-/border-/
 * from-/to-/ring- классы Tailwind из компонентов юнитов и проверяем, какие из них
 * НЕ покрыты тёмной remap-системой globals.css.
 *
 * Покрытие = 1) системные переменные .dark { --color-X-50/100 } для уровней 50/100
 *            2) точечные правила .dark .bg-... / .text-... / .border-... в utilities
 * Классы уровней 200-300 для фонов/градиентов — кандидаты в «кислоту» ( borders 200
 * тоже включаем, но помечаем), 400+ считаем «кнопочными» (белый текст) — отдельно.
 */
import fs from 'fs';
import path from 'path';

const ROOT = '/home/z/my-project';
const files = [
  'src/components/duel/blocks-view.tsx',
  'src/components/duel/unit-view.tsx',
  'src/components/duel/lesson-extra-blocks.tsx',
  'src/components/duel/lesson-stepper.tsx',
  'src/components/duel/quiz-runner.tsx',
  'src/components/duel/question-card.tsx',
  'src/components/duel/study-view.tsx',
  'src/components/duel/unit-editor.tsx',
  'src/components/duel/unit-content-editor.tsx',
  'src/components/duel/quiz-setup-fields.tsx',
  'src/components/duel/vocabulary-picker-dialog.tsx',
  'src/components/duel/words-deck-dialog.tsx',
  'src/components/duel/word-mistakes-dialog.tsx',
];

const css = fs.readFileSync(path.join(ROOT, 'src/app/globals.css'), 'utf8');

// 1) системные переменные: --color-orange-50: … внутри .dark { ... }
const sysVarCovered = new Set();
for (const m of css.matchAll(/--color-([a-z]+)-(\d+)/g)) {
  sysVarCovered.add(`${m[1]}-${m[2]}`);
}

// 2) точечные правила: .dark .bg-teal-200 и т.п.
const dotRules = new Set();
for (const m of css.matchAll(/\.dark\s+(?:\.\S*\\?:)?\.?([a-z]+)-([a-z]+)-(\d{2,3})(?:\\\/(\d+))?/g)) {
  // m[1] = префикс (bg/text/border/from/hover:bg...)
}
// проще: собрать все вхождения вида <prefix>-<color>-<num> из селекторов .dark
for (const m of css.matchAll(/\.dark\s+[^{]*?([a-z]+(?:\\:[a-z]+)?)-([a-z]+)-(\d{2,3})(?:\\\/(\d+))?/g)) {
  const prefix = m[1].replace(/\\:/g, ':');
  const color = m[2];
  const num = m[3];
  dotRules.add(`${prefix}-${color}-${num}`);
}

const colorNames = 'orange|amber|teal|emerald|green|lime|sky|cyan|blue|indigo|violet|purple|fuchsia|rose|red|yellow|pink|gray|slate|stone|neutral|zinc';
const classRe = new RegExp(`(?:bg|text|border|from|to|via|ring|fill|stroke|divide|outline|decoration|accent|caret)-(?:${colorNames})-(\\d{2,3})(?:\\/(\\d{1,2}))?`, 'g');

const usage = new Map(); // class -> [file:line]
for (const rel of files) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) continue;
  const lines = fs.readFileSync(p, 'utf8').split('\n');
  lines.forEach((line, i) => {
    // пропускаем строки с dark:
    if (/(^|\s|'|")dark:/.test(line)) return;
    for (const m of line.matchAll(classRe)) {
      const cls = m[0];
      if (!usage.has(cls)) usage.set(cls, []);
      usage.set(cls, usage.get(cls).concat(`${rel.split('/').pop()}:${i + 1}`));
    }
  });
}

function covered(cls) {
  // bg-teal-200 -> системные переменные покрывают только 50/100
  const m = cls.match(new RegExp(`^([a-z]+)-(${colorNames})-(\\d{2,3})(?:\\/(\\d{1,2}))?$`));
  if (!m) return true;
  const [, prefix, color, num] = m;
  if (sysVarCovered.has(`${color}-${num}`)) return true; // системная переменная
  if (dotRules.has(cls) || dotRules.has(`${prefix}:${cls}`)) return true;
  if (dotRules.has(cls.split('/')[0])) return true;
  return false;
}

const rows = [...usage.entries()].sort((a, b) => a[0].localeCompare(b[0]));
const uncovered = rows.filter(([cls]) => !covered(cls));
console.log('=== НЕ ПОКРЫТЫЕ ночной темой (кандидаты в «кислоту») ===');
for (const [cls, locs] of uncovered) {
  console.log(`${cls.padEnd(28)} ${[...new Set(locs)].slice(0, 4).join(', ')}`);
}
console.log(`\nвсего классов: ${rows.length}, не покрыто: ${uncovered.length}`);
