// Перерисовка аватарок Муми-тролля, Малышки Мю и Снусмумрика в плоском 2D-стиле.
// Муми-тролль — по кадру из мультфильма (сидит с жёлтой кружкой чая, цвета сохранены).
// Малышка Мю и Снусмумрик — чёрно-белая (тёмно-бирюзовая) линейная графика с жёлтыми
// акцентами, как на карточках справочника.
// Запуск: bun scripts/make-moomin-avatars.ts
import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'

const OUT_DIR = 'public/avatars'

// ─── Муми-тролль: сидит и держит жёлтую кружку с чаем ─────────────────────────
// Плоские цвета из мультфильма: серо-голубое тело, светлая морда, розовые ушки,
// тёмно-синие глаза, жёлтая кружка.
const MOOMIN = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <!-- ноги (сидит, ступни вперёд) -->
  <rect x="196" y="440" width="54" height="64" rx="27" fill="#b3c3d6"/>
  <rect x="262" y="440" width="54" height="64" rx="27" fill="#b3c3d6"/>
  <ellipse cx="222" cy="498" rx="30" ry="22" fill="#e9e5d8"/>
  <ellipse cx="290" cy="498" rx="30" ry="22" fill="#e9e5d8"/>
  <!-- тело -->
  <rect x="160" y="300" width="192" height="180" rx="42" fill="#b3c3d6"/>
  <!-- живот -->
  <ellipse cx="256" cy="424" rx="66" ry="54" fill="#f2f0e8"/>
  <!-- ушки (за головой) -->
  <ellipse cx="132" cy="82" rx="40" ry="54" transform="rotate(-18 132 82)" fill="#b3c3d6"/>
  <ellipse cx="380" cy="82" rx="40" ry="54" transform="rotate(18 380 82)" fill="#b3c3d6"/>
  <ellipse cx="136" cy="88" rx="22" ry="34" transform="rotate(-18 136 88)" fill="#eec9c9"/>
  <ellipse cx="376" cy="88" rx="22" ry="34" transform="rotate(18 376 88)" fill="#eec9c9"/>
  <!-- голова -->
  <ellipse cx="256" cy="202" rx="158" ry="148" fill="#b3c3d6"/>
  <!-- морда -->
  <ellipse cx="256" cy="284" rx="128" ry="92" fill="#f2f0e8"/>
  <!-- брови -->
  <path d="M 178 148 Q 203 132 228 148" stroke="#66788e" stroke-width="6" fill="none" stroke-linecap="round"/>
  <path d="M 284 148 Q 309 132 334 148" stroke="#66788e" stroke-width="6" fill="none" stroke-linecap="round"/>
  <!-- глаза -->
  <ellipse cx="203" cy="192" rx="27" ry="35" fill="#ffffff"/>
  <ellipse cx="309" cy="192" rx="27" ry="35" fill="#ffffff"/>
  <circle cx="203" cy="200" r="13" fill="#33507a"/>
  <circle cx="309" cy="200" r="13" fill="#33507a"/>
  <circle cx="198" cy="194" r="5" fill="#ffffff"/>
  <circle cx="304" cy="194" r="5" fill="#ffffff"/>
  <!-- улыбка -->
  <path d="M 240 324 Q 256 336 272 324" stroke="#57544a" stroke-width="5" fill="none" stroke-linecap="round"/>
  <!-- руки к кружке -->
  <path d="M 178 352 Q 204 400 244 410" stroke="#b3c3d6" stroke-width="30" fill="none" stroke-linecap="round"/>
  <path d="M 334 352 Q 308 400 268 410" stroke="#b3c3d6" stroke-width="30" fill="none" stroke-linecap="round"/>
  <!-- кружка с чаем -->
  <path d="M 288 398 C 312 392 316 420 288 424" stroke="#e3b64f" stroke-width="11" fill="none"/>
  <rect x="224" y="380" width="64" height="58" rx="12" fill="#f0d264"/>
  <rect x="224" y="380" width="64" height="15" rx="7.5" fill="#d9b64f"/>
  <!-- ладошки на кружке -->
  <circle cx="228" cy="412" r="17" fill="#f2f0e8"/>
  <circle cx="284" cy="412" r="17" fill="#f2f0e8"/>
</svg>
`

// ─── Малышка Мю: хитрая и злая, пучок, бирюзовое платье, жёлтый шарф ───────────
// Линейная графика: тёмно-бирюзовый контур, белая заливка, сплошное платье.
const LITTLE_MY = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <g stroke="#1e4d4e" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">
    <!-- руки в стороны -->
    <path d="M 212 356 L 156 406" stroke="#1e4d4e" stroke-width="30" fill="none"/>
    <path d="M 212 356 L 156 406" stroke="#ffffff" stroke-width="16" fill="none"/>
    <path d="M 300 356 L 356 406" stroke="#1e4d4e" stroke-width="30" fill="none"/>
    <path d="M 300 356 L 356 406" stroke="#ffffff" stroke-width="16" fill="none"/>
    <circle cx="150" cy="412" r="15" fill="#ffffff"/>
    <circle cx="362" cy="412" r="15" fill="#ffffff"/>
    <!-- ножки -->
    <rect x="228" y="448" width="22" height="26" rx="9" fill="#1e4d4e"/>
    <rect x="262" y="448" width="22" height="26" rx="9" fill="#1e4d4e"/>
    <!-- платье -->
    <path d="M 218 330 C 204 372 198 416 198 448 L 314 448 C 314 416 308 372 294 330 Z" fill="#2a6f68"/>
    <!-- голова -->
    <ellipse cx="256" cy="228" rx="116" ry="106" fill="#ffffff"/>
    <!-- пряди у щёк -->
    <path d="M 150 232 Q 142 280 158 306" fill="none" stroke-width="7"/>
    <path d="M 362 232 Q 370 280 354 306" fill="none" stroke-width="7"/>
    <!-- пучок -->
    <ellipse cx="256" cy="102" rx="64" ry="56" fill="#ffffff"/>
    <path d="M 224 96 Q 256 70 288 96" fill="none" stroke-width="6"/>
    <path d="M 214 118 Q 256 88 298 118" fill="none" stroke-width="6"/>
    <!-- чёлка -->
    <path d="M 152 190 Q 180 150 256 148 Q 332 150 360 190" fill="none" stroke-width="7"/>
    <!-- брови сердитые -->
    <path d="M 168 178 L 234 200" fill="none" stroke-width="10"/>
    <path d="M 344 178 L 278 200" fill="none" stroke-width="10"/>
    <!-- глаза -->
    <circle cx="212" cy="232" r="36" fill="#ffffff"/>
    <circle cx="300" cy="232" r="36" fill="#ffffff"/>
    <circle cx="220" cy="238" r="13" fill="#12333a" stroke="none"/>
    <circle cx="292" cy="238" r="13" fill="#12333a" stroke="none"/>
    <!-- нос -->
    <circle cx="256" cy="272" r="6" fill="#1e4d4e" stroke="none"/>
    <!-- рот -->
    <path d="M 238 302 Q 256 292 274 302" fill="none" stroke-width="8"/>
  </g>
  <!-- жёлтый шарф -->
  <rect x="212" y="322" width="88" height="28" rx="14" fill="#f2c230"/>
  <rect x="292" y="336" width="26" height="44" rx="12" fill="#f2c230"/>
</svg>
`

// ─── Снусмумрик: шляпа с жёлтыми цветами, трубка, дым ──────────────────────────
// Та же чёрно-белая линейная графика; жёлтые цветы на шляпе — как на карточке.
const SNUFKIN = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <g stroke="#1e4d4e" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">
    <!-- руки -->
    <path d="M 216 352 L 178 424" stroke="#1e4d4e" stroke-width="30" fill="none"/>
    <path d="M 216 352 L 178 424" stroke="#ffffff" stroke-width="16" fill="none"/>
    <path d="M 296 352 L 334 424" stroke="#1e4d4e" stroke-width="30" fill="none"/>
    <path d="M 296 352 L 334 424" stroke="#ffffff" stroke-width="16" fill="none"/>
    <circle cx="174" cy="432" r="14" fill="#ffffff"/>
    <circle cx="338" cy="432" r="14" fill="#ffffff"/>
    <!-- ножки -->
    <rect x="230" y="462" width="22" height="24" rx="9" fill="#1e4d4e"/>
    <rect x="262" y="462" width="22" height="24" rx="9" fill="#1e4d4e"/>
    <!-- туловище (старый плащ) -->
    <path d="M 220 330 C 208 366 206 428 208 462 L 304 462 C 306 428 304 366 292 330 Z" fill="#ffffff"/>
    <circle cx="256" cy="380" r="5" fill="#1e4d4e" stroke="none"/>
    <circle cx="256" cy="412" r="5" fill="#1e4d4e" stroke="none"/>
    <!-- лицо -->
    <ellipse cx="256" cy="248" rx="96" ry="78" fill="#ffffff"/>
    <!-- глаза-точки -->
    <circle cx="226" cy="244" r="8" fill="#12333a" stroke="none"/>
    <circle cx="286" cy="244" r="8" fill="#12333a" stroke="none"/>
    <!-- нос -->
    <circle cx="256" cy="266" r="6" fill="#1e4d4e" stroke="none"/>
    <!-- рот -->
    <path d="M 240 292 Q 258 300 276 290" fill="none" stroke-width="7"/>
    <!-- шляпа: тулья -->
    <path d="M 256 44 C 186 44 156 118 158 172 L 354 172 C 356 118 326 44 256 44 Z" fill="#ffffff"/>
    <!-- шляпа: поля -->
    <ellipse cx="256" cy="178" rx="150" ry="36" fill="#ffffff"/>
    <!-- трубка -->
    <path d="M 268 292 Q 308 318 336 346" fill="none" stroke-width="8"/>
    <ellipse cx="344" cy="356" rx="20" ry="24" fill="#ffffff"/>
    <ellipse cx="344" cy="344" rx="13" ry="6" fill="#12333a" stroke="none"/>
    <!-- дым -->
    <path d="M 352 326 Q 376 304 362 284 Q 350 266 368 250" fill="none" stroke="#8fb0ae" stroke-width="6" opacity="0.85"/>
  </g>
  <!-- жёлтые цветы на шляпе -->
  <g fill="#f2c230">
    <g transform="translate(188 158)">
      <circle cx="0" cy="-9" r="8"/><circle cx="9" cy="-3" r="8"/><circle cx="5" cy="8" r="8"/><circle cx="-5" cy="8" r="8"/><circle cx="-9" cy="-3" r="8"/>
    </g>
    <g transform="translate(256 150)">
      <circle cx="0" cy="-9" r="8"/><circle cx="9" cy="-3" r="8"/><circle cx="5" cy="8" r="8"/><circle cx="-5" cy="8" r="8"/><circle cx="-9" cy="-3" r="8"/>
    </g>
    <g transform="translate(324 158)">
      <circle cx="0" cy="-9" r="8"/><circle cx="9" cy="-3" r="8"/><circle cx="5" cy="8" r="8"/><circle cx="-5" cy="8" r="8"/><circle cx="-9" cy="-3" r="8"/>
    </g>
  </g>
  <g fill="#e0a52e">
    <circle cx="188" cy="158" r="6"/><circle cx="256" cy="150" r="6"/><circle cx="324" cy="158" r="6"/>
  </g>
</svg>
`

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const jobs: [string, string][] = [
    ['moomin2', MOOMIN],
    ['little-my2', LITTLE_MY],
    ['snufkin', SNUFKIN],
  ]
  for (const [name, svg] of jobs) {
    await sharp(Buffer.from(svg), { density: 300 })
      .resize(512, 512)
      .png()
      .toFile(`${OUT_DIR}/${name}.png`)
    console.log(`OK ${OUT_DIR}/${name}.png`)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
