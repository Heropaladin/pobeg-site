'use client'

import { memo } from 'react'
import type { CSSProperties } from 'react'

// ─── «Побег от Оли»: SVG-арт сцены в стиле референса ─────────────────────────
// Мультяшное тёмно-бирюзовое болото: вода с кувшинками, камыши, камни, лилии,
// светлячки и evolving жаба в центре. Всё рисуется вектором — сцена остаётся
// чёткой на любом экране (полный fullscreen) и почти не весит.

// ─── Общие палитры ───────────────────────────────────────────────────────────

const OUTLINE = '#7c4a24' // контур жабы
const OUTLINE_GREEN = '#3f7a48' // контур головастика/лягушонка

interface ToadLook {
  scale: number
  light?: string
  dark?: string
  belly?: string
  wide?: number
  smirk?: boolean
  brows?: boolean
  arms?: boolean
  hat?: boolean
  crown?: boolean
}

// Облик жабы по стадиям эволюции (0 — головастик, рисуется отдельно)
const STAGE_LOOKS: (ToadLook | null)[] = [
  null,
  { scale: 0.55, light: '#8dbf62', dark: '#628f3d', belly: '#dcecb2' },
  { scale: 0.72 },
  { scale: 0.78, hat: true },
  { scale: 0.85, brows: true, arms: true },
  { scale: 1.02, wide: 1.16, smirk: true },
  { scale: 0.95, crown: true },
]

// ─── Мелкие декорации ────────────────────────────────────────────────────────

function LilyPad({ x, y, r, rot = 0, tone = '#2e8b62' }: { x: number; y: number; r: number; rot?: number; tone?: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <ellipse rx={r} ry={r * 0.42} fill={tone} stroke="#1c5c40" strokeWidth={3} />
      <path d={`M 0,0 L ${r * 0.9},${-r * 0.13} L ${r * 0.82},${r * 0.2} Z`} fill="#0f3d2c" opacity={0.55} />
      <ellipse rx={r * 0.5} ry={r * 0.16} fill="#48b481" opacity={0.4} />
    </g>
  )
}

function Ripple({ x, y, r, delay = 0 }: { x: number; y: number; r: number; delay?: number }) {
  return (
    <ellipse
      className="frog-ripple"
      style={delay ? { animationDelay: `${delay}s` } : undefined}
      transform={`translate(${x} ${y})`}
      rx={r}
      ry={r * 0.3}
      fill="none"
      stroke="#bfe9d8"
      strokeWidth={3}
      opacity={0.35}
    />
  )
}

function Reed({ x, baseY, h, lean = 0, head = true }: { x: number; baseY: number; h: number; lean?: number; head?: boolean }) {
  const tipX = lean
  const tipY = -h
  return (
    <g transform={`translate(${x} ${baseY})`}>
      <path d={`M 0,0 C ${tipX * 0.3},${tipY * 0.45} ${tipX * 0.7},${tipY * 0.75} ${tipX},${tipY}`} stroke="#0f3d33" strokeWidth={6} fill="none" strokeLinecap="round" />
      <path d={`M 0,-4 C ${-h * 0.1 - 20},${-h * 0.45} ${-h * 0.16 - 30},${-h * 0.7} ${-h * 0.2 - 42},${-h * 0.92}`} stroke="#134a3d" strokeWidth={5} fill="none" strokeLinecap="round" />
      <path d={`M 0,-2 C ${h * 0.08 + 14},${-h * 0.5} ${h * 0.12 + 26},${-h * 0.72} ${h * 0.15 + 34},${-h * 0.94}`} stroke="#0c352c" strokeWidth={5} fill="none" strokeLinecap="round" />
      {head && <ellipse cx={tipX} cy={tipY - 26} rx={9} ry={30} fill="#5d4127" />}
      {head && <ellipse cx={tipX} cy={tipY - 62} rx={4} ry={12} fill="#0f3d33" />}
    </g>
  )
}

function Lotus({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  const petals = [0, 60, 120, 180, 240, 300]
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {petals.map((a) => (
        <ellipse key={a} transform={`rotate(${a}) translate(0 -16)`} rx={10} ry={18} fill="#f2a7c3" stroke="#d97ba4" strokeWidth={2} />
      ))}
      <circle r={9} fill="#f7d452" />
    </g>
  )
}

function Rock({ x, y, rx, ry }: { x: number; y: number; rx: number; ry: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse rx={rx} ry={ry} fill="#1d3a35" />
      <ellipse cx={-rx * 0.2} cy={-ry * 0.3} rx={rx * 0.6} ry={ry * 0.5} fill="#2a5148" />
      <ellipse cx={rx * 0.25} cy={ry * 0.15} rx={rx * 0.4} ry={ry * 0.3} fill="#16302b" />
    </g>
  )
}

// Светлячки: мягкое свечение + дрейф (CSS-анимация .frog-firefly)
const FIREFLIES: { x: number; y: number; r: number; delay: number; dur: number }[] = [
  { x: 300, y: 220, r: 3, delay: 0, dur: 5.2 },
  { x: 470, y: 150, r: 2.4, delay: 1.1, dur: 6.1 },
  { x: 640, y: 260, r: 3.4, delay: 2.2, dur: 5.6 },
  { x: 900, y: 180, r: 2.8, delay: 0.6, dur: 6.4 },
  { x: 1080, y: 260, r: 3.2, delay: 1.7, dur: 5.1 },
  { x: 1230, y: 170, r: 2.4, delay: 3.1, dur: 6.2 },
  { x: 380, y: 380, r: 2.2, delay: 2.7, dur: 5.9 },
  { x: 1010, y: 400, r: 2.6, delay: 0.9, dur: 5.4 },
  { x: 760, y: 120, r: 2.2, delay: 3.6, dur: 6.6 },
  { x: 140, y: 300, r: 2.8, delay: 1.4, dur: 5.7 },
]

function Fireflies() {
  return (
    <>
      {FIREFLIES.map((f, i) => (
        <g key={i} className="frog-firefly" style={{ animationDelay: `${f.delay}s`, animationDuration: `${f.dur}s` }} transform={`translate(${f.x} ${f.y})`}>
          <circle r={f.r * 4} fill="url(#fs-glow)" />
          <circle r={f.r} fill="#ffe9a3" />
        </g>
      ))}
    </>
  )
}

// ─── Персонажи ───────────────────────────────────────────────────────────────

// Жаба на кувшинке (вид спереди, милый стиль референса)
function Toad({ look }: { look: ToadLook }) {
  const light = look.light ?? '#d89a55'
  const dark = look.dark ?? '#b5763a'
  const belly = look.belly ?? '#f2dcab'
  const outline = look.light ? OUTLINE_GREEN : OUTLINE
  return (
    <g transform={`scale(${look.scale})`} className="frog-breathe">
      <g transform={`scale(${look.wide ?? 1} 1)`}>
        {/* аура легенды */}
        {look.crown && <circle cx={0} cy={-30} r={150} fill="url(#fs-aura)" />}
        {/* задние лапы и ступни */}
        <ellipse cx={-80} cy={60} rx={40} ry={30} fill={dark} stroke={outline} strokeWidth={4} />
        <ellipse cx={80} cy={60} rx={40} ry={30} fill={dark} stroke={outline} strokeWidth={4} />
        <ellipse cx={-72} cy={88} rx={30} ry={13} fill={light} stroke={outline} strokeWidth={4} />
        <ellipse cx={72} cy={88} rx={30} ry={13} fill={light} stroke={outline} strokeWidth={4} />
        {/* руки-бицепсы жабы-спринтера */}
        {look.arms && (
          <>
            <path d="M -90,10 C -124,-4 -126,-52 -98,-66" stroke={dark} strokeWidth={18} fill="none" strokeLinecap="round" />
            <path d="M 90,10 C 124,-4 126,-52 98,-66" stroke={dark} strokeWidth={18} fill="none" strokeLinecap="round" />
            <circle cx={-98} cy={-68} r={17} fill={light} stroke={outline} strokeWidth={4} />
            <circle cx={98} cy={-68} r={17} fill={light} stroke={outline} strokeWidth={4} />
          </>
        )}
        {/* тело */}
        <path d="M -96,28 C -96,-34 -58,-98 0,-98 C 58,-98 96,-34 96,28 C 96,84 56,96 0,96 C -56,96 -96,84 -96,28 Z" fill={light} stroke={outline} strokeWidth={5} />
        {/* живот */}
        <ellipse cx={0} cy={46} rx={58} ry={40} fill={belly} />
        {/* пятна */}
        <ellipse cx={-64} cy={-6} rx={14} ry={9} fill={dark} opacity={0.75} />
        <ellipse cx={66} cy={4} rx={12} ry={8} fill={dark} opacity={0.75} />
        <ellipse cx={-44} cy={-54} rx={11} ry={7} fill={dark} opacity={0.7} />
        <ellipse cx={48} cy={-58} rx={9} ry={6} fill={dark} opacity={0.7} />
        {/* глаза-бугры */}
        <circle cx={-40} cy={-92} r={30} fill={light} stroke={outline} strokeWidth={5} />
        <circle cx={40} cy={-92} r={30} fill={light} stroke={outline} strokeWidth={5} />
        <circle cx={-40} cy={-94} r={17} fill="#ffffff" />
        <circle cx={40} cy={-94} r={17} fill="#ffffff" />
        <circle cx={-37} cy={-90} r={9} fill="#22262d" />
        <circle cx={43} cy={-90} r={9} fill="#22262d" />
        <circle cx={-34} cy={-96} r={3.5} fill="#ffffff" />
        <circle cx={47} cy={-96} r={3.5} fill="#ffffff" />
        {/* румянец */}
        <ellipse cx={-60} cy={-24} rx={15} ry={9} fill="#e8927c" opacity={0.5} />
        <ellipse cx={60} cy={-24} rx={15} ry={9} fill="#e8927c" opacity={0.5} />
        {/* ноздри */}
        <circle cx={-9} cy={-60} r={2.6} fill="#7a4a26" />
        <circle cx={9} cy={-60} r={2.6} fill="#7a4a26" />
        {/* рот */}
        {look.smirk ? (
          <path d="M -32,-38 Q 8,-10 42,-34" stroke={outline} strokeWidth={5} fill="none" strokeLinecap="round" />
        ) : (
          <path d="M -28,-36 Q 0,-14 28,-36" stroke={outline} strokeWidth={5} fill="none" strokeLinecap="round" />
        )}
        {/* брови спортсмена */}
        {look.brows && (
          <>
            <path d="M -58,-116 L -28,-108" stroke={outline} strokeWidth={6} strokeLinecap="round" />
            <path d="M 58,-116 L 28,-108" stroke={outline} strokeWidth={6} strokeLinecap="round" />
          </>
        )}
        {/* передние лапки */}
        <ellipse cx={-44} cy={94} rx={20} ry={11} fill={light} stroke={outline} strokeWidth={4} />
        <ellipse cx={44} cy={94} rx={20} ry={11} fill={light} stroke={outline} strokeWidth={4} />
        {/* шляпа исследователя */}
        {look.hat && (
          <g transform="translate(0 -120)">
            <ellipse cx={0} cy={2} rx={64} ry={15} fill="#8a5a33" stroke="#5d3a1e" strokeWidth={4} />
            <path d="M -34,0 C -34,-32 -20,-44 0,-44 C 20,-44 34,-32 34,0" fill="#7a4e2b" stroke="#5d3a1e" strokeWidth={4} />
            <path d="M -34,-6 L 34,-6" stroke="#4e3117" strokeWidth={7} />
            <path d="M 30,-40 C 44,-58 54,-50 62,-62 C 62,-46 54,-38 42,-32" fill="#c95f3f" />
          </g>
        )}
        {/* корона легенды */}
        {look.crown && (
          <g transform="translate(0 -152)">
            <path d="M -42,6 L -46,-36 L -20,-16 L 0,-44 L 20,-16 L 46,-36 L 42,6 Z" fill="#f7c948" stroke="#b8860b" strokeWidth={4} strokeLinejoin="round" />
            <circle cx={0} cy={-8} r={6} fill="#e34b4b" />
            <circle cx={-28} cy={-2} r={4.5} fill="#57b26a" />
            <circle cx={28} cy={-2} r={4.5} fill="#57b26a" />
          </g>
        )}
      </g>
    </g>
  )
}

// Головастик (стадия 0) — плавает над кувшинкой с кругами на воде
function Tadpole() {
  return (
    <g transform="translate(720 455)">
      <g className="frog-breathe">
        <path d="M 30,4 C 64,-12 92,14 126,0 C 96,26 72,20 30,22 Z" fill="#69a86f" stroke={OUTLINE_GREEN} strokeWidth={4} />
        <circle cx={0} cy={0} r={44} fill="#7fbf85" stroke={OUTLINE_GREEN} strokeWidth={5} />
        <ellipse cx={0} cy={18} rx={26} ry={17} fill="#cfe8c0" />
        <circle cx={-15} cy={-20} r={15} fill="#ffffff" stroke={OUTLINE_GREEN} strokeWidth={3} />
        <circle cx={15} cy={-20} r={15} fill="#ffffff" stroke={OUTLINE_GREEN} strokeWidth={3} />
        <circle cx={-13} cy={-17} r={7} fill="#22262d" />
        <circle cx={17} cy={-17} r={7} fill="#22262d" />
        <circle cx={-11} cy={-22} r={2.6} fill="#ffffff" />
        <circle cx={19} cy={-22} r={2.6} fill="#ffffff" />
        <ellipse cx={-24} cy={2} rx={8} ry={5} fill="#e8927c" opacity={0.5} />
        <ellipse cx={24} cy={2} rx={8} ry={5} fill="#e8927c" opacity={0.5} />
        <path d="M -10,4 Q 0,14 10,4" stroke={OUTLINE_GREEN} strokeWidth={4} fill="none" strokeLinecap="round" />
      </g>
      <Ripple x={0} y={62} r={64} />
      <Ripple x={0} y={62} r={64} delay={1.7} />
    </g>
  )
}

// ─── Сцена болота (фон игры) ─────────────────────────────────────────────────

function FrogSceneBase({ stageIndex }: { stageIndex: number }) {
  const look = STAGE_LOOKS[stageIndex] ?? STAGE_LOOKS[2]
  return (
    <svg className="h-full w-full" viewBox="0 0 1440 810" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="fs-water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0a3f39" />
          <stop offset="45%" stopColor="#10635a" />
          <stop offset="100%" stopColor="#072a26" />
        </linearGradient>
        <radialGradient id="fs-centerGlow" cx="50%" cy="46%" r="55%">
          <stop offset="0%" stopColor="#2fa28c" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#2fa28c" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="fs-vignette" cx="50%" cy="44%" r="72%">
          <stop offset="55%" stopColor="#031d19" stopOpacity="0" />
          <stop offset="100%" stopColor="#031d19" stopOpacity="0.66" />
        </radialGradient>
        <radialGradient id="fs-glow">
          <stop offset="0%" stopColor="#ffe9a3" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#ffe9a3" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="fs-aura">
          <stop offset="0%" stopColor="#f7c948" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#f7c948" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* вода */}
      <rect width="1440" height="810" fill="url(#fs-water)" />
      <ellipse cx={720} cy={430} rx={640} ry={340} fill="url(#fs-centerGlow)" />

      {/* силуэт тёмной листвы сверху */}
      <path d="M 0,0 L 1440,0 L 1440,90 C 1300,120 1180,70 1040,96 C 900,122 780,66 640,88 C 500,110 360,70 220,94 C 130,110 60,84 0,96 Z" fill="#05221e" opacity={0.85} />

      {/* блики на воде */}
      <g opacity={0.14} stroke="#d9fff2" strokeWidth={3} strokeLinecap="round">
        <path d="M 200,300 L 320,300" />
        <path d="M 1130,330 L 1240,330" />
        <path d="M 430,720 L 560,720" />
        <path d="M 950,740 L 1080,740" />
        <path d="M 90,560 L 190,560" />
        <path d="M 1300,600 L 1400,600" />
      </g>

      {/* камни */}
      <Rock x={110} y={430} rx={90} ry={52} />
      <Rock x={185} y={470} rx={60} ry={36} />
      <Rock x={1355} y={470} rx={80} ry={46} />

      {/* дальние камыши */}
      <Reed x={280} baseY={330} h={130} lean={26} head={false} />
      <Reed x={1180} baseY={340} h={120} lean={-22} head={false} />

      {/* маленькие кувшинки */}
      <Ripple x={350} y={640} r={90} delay={0.8} />
      <LilyPad x={350} y={640} r={80} rot={20} />
      <LilyPad x={1050} y={650} r={88} rot={-14} tone="#2a8159" />
      <LilyPad x={190} y={580} r={58} rot={45} tone="#256e4d" />
      <LilyPad x={1255} y={560} r={62} rot={-40} tone="#256e4d" />
      <Ripple x={530} y={720} r={76} delay={2.4} />
      <LilyPad x={530} y={720} r={64} rot={10} tone="#256e4d" />
      <LilyPad x={935} y={735} r={60} rot={-25} tone="#225f45" />

      {/* центральная кувшинка с жабой */}
      <Ripple x={720} y={590} r={230} delay={0.4} />
      <Ripple x={720} y={590} r={230} delay={2.9} />
      <ellipse cx={720} cy={585} rx={235} ry={98} fill="#173a30" opacity={0.55} />
      <LilyPad x={720} y={585} r={215} rot={8} tone="#2e8b62" />
      {stageIndex <= 0 ? <Tadpole /> : (
        <g transform="translate(720 500)">
          <Toad look={look} />
        </g>
      )}

      {/* лилии и передний план */}
      <Lotus x={150} y={730} s={1.15} />
      <Lotus x={1330} y={745} s={0.95} />
      <LilyPad x={80} y={770} r={110} rot={30} tone="#1e5f45" />
      <LilyPad x={1390} y={780} r={100} rot={-18} tone="#1e5f45" />

      {/* камыши по краям (передний план) */}
      <Reed x={70} baseY={810} h={330} lean={30} />
      <Reed x={150} baseY={810} h={260} lean={-18} />
      <Reed x={235} baseY={810} h={300} lean={44} />
      <Reed x={40} baseY={810} h={210} lean={-8} head={false} />
      <Reed x={1370} baseY={810} h={320} lean={-34} />
      <Reed x={1290} baseY={810} h={250} lean={22} />
      <Reed x={1420} baseY={810} h={280} lean={-16} />
      <Reed x={1210} baseY={810} h={200} lean={10} head={false} />

      {/* светлячки и виньетка */}
      <Fireflies />
      <rect width="1440" height="810" fill="url(#fs-vignette)" />
    </svg>
  )
}

// memo: таймер игры тикает каждую секунду — сцена не должна перерисовываться
export const FrogScene = memo(FrogSceneBase)

// ─── Оля подсматривает из-за панели словаря ──────────────────────────────────

function OlyaPeekBase({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg className={className} style={style} viewBox="0 0 320 400" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      <defs>
        <linearGradient id="fo-coat" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f7f5ee" />
          <stop offset="100%" stopColor="#ddd8c9" />
        </linearGradient>
      </defs>

      {/* волосы сзади */}
      <ellipse cx={160} cy={112} rx={88} ry={76} fill="#3a2a21" />
      <path d="M 74,140 C 58,200 66,232 92,244 C 76,206 80,170 92,146 Z" fill="#3a2a21" />
      <path d="M 246,140 C 262,200 254,232 228,244 C 244,206 240,170 228,146 Z" fill="#3a2a21" />

      {/* шея и голова */}
      <rect x={145} y={212} width={30} height={34} fill="#f0d0b2" stroke="#a5744a" strokeWidth={2.5} />
      <ellipse cx={160} cy={145} rx={74} ry={80} fill="#f6d9be" stroke="#a5744a" strokeWidth={3} />

      {/* чёлка под банданой */}
      <path d="M 88,104 L 104,84 L 118,100 L 134,80 L 150,98 L 166,78 L 182,98 L 198,80 L 212,100 L 226,84 L 236,104 C 220,92 190,86 160,86 C 130,86 102,92 88,104 Z" fill="#46331f" />

      {/* бандана в горошек */}
      <path d="M 74,96 C 92,26 228,26 246,96 C 234,52 202,34 160,34 C 118,34 86,52 74,96 Z" fill="#17171d" />
      <circle cx={104} cy={64} r={4} fill="#ffffff" opacity={0.85} />
      <circle cx={132} cy={48} r={4} fill="#ffffff" opacity={0.85} />
      <circle cx={160} cy={40} r={4} fill="#ffffff" opacity={0.85} />
      <circle cx={188} cy={48} r={4} fill="#ffffff" opacity={0.85} />
      <circle cx={214} cy={64} r={4} fill="#ffffff" opacity={0.85} />
      <circle cx={120} cy={80} r={3.4} fill="#ffffff" opacity={0.7} />
      <circle cx={200} cy={80} r={3.4} fill="#ffffff" opacity={0.7} />
      <path d="M 244,88 L 282,66 L 268,100 L 290,118 L 248,114 Z" fill="#17171d" />

      {/* брови — хитрый прищур */}
      <path d="M 110,122 L 138,131" stroke="#2a1c14" strokeWidth={6.5} strokeLinecap="round" />
      <path d="M 210,122 L 182,131" stroke="#2a1c14" strokeWidth={6.5} strokeLinecap="round" />

      {/* глаза, смотрят на лягушку (влево-вниз) */}
      <ellipse cx={126} cy={144} rx={16} ry={13} fill="#ffffff" stroke="#7c5a3a" strokeWidth={2} />
      <ellipse cx={194} cy={144} rx={16} ry={13} fill="#ffffff" stroke="#7c5a3a" strokeWidth={2} />
      <circle cx={119} cy={147} r={6.5} fill="#4a2f1d" />
      <circle cx={187} cy={147} r={6.5} fill="#4a2f1d" />
      <path d="M 112,136 C 118,131 134,131 139,135" stroke="#a5744a" strokeWidth={2.5} fill="none" />
      <path d="M 181,135 C 186,131 202,131 208,136" stroke="#a5744a" strokeWidth={2.5} fill="none" />

      {/* нос */}
      <path d="M 160,156 C 156,164 156,169 162,171" stroke="#a5744a" strokeWidth={3} fill="none" strokeLinecap="round" />

      {/* румянец */}
      <ellipse cx={102} cy={166} rx={13} ry={7.5} fill="#e8927c" opacity={0.4} />
      <ellipse cx={218} cy={166} rx={13} ry={7.5} fill="#e8927c" opacity={0.4} />

      {/* огромная хитрая ухмылка с зубами */}
      <path d="M 102,178 C 130,224 190,224 218,178 C 212,212 186,226 160,226 C 134,226 108,212 102,178 Z" fill="#7e2a2a" stroke="#571c1c" strokeWidth={3} />
      <path d="M 106,182 Q 160,216 214,182 L 212,194 Q 160,228 108,194 Z" fill="#ffffff" />
      <path d="M 132,196 L 132,210 M 160,202 L 160,216 M 188,196 L 188,210" stroke="#d9c9c0" strokeWidth={2.5} />

      {/* халат */}
      <path d="M 34,400 L 34,332 C 34,286 62,266 106,256 L 128,248 L 192,248 L 214,256 C 258,266 286,286 286,332 L 286,400 Z" fill="url(#fo-coat)" stroke="#b9b5a8" strokeWidth={3} />
      <path d="M 128,248 C 138,272 150,280 160,292 C 170,280 182,272 192,248" fill="#2b2b33" />
      <path d="M 128,248 L 160,292 L 152,400 L 108,400 L 104,280 Z" fill="#ecebe2" opacity={0.6} />
      <path d="M 192,248 L 160,292 L 168,400 L 212,400 L 216,280 Z" fill="#ecebe2" opacity={0.6} />
      <path d="M 160,292 L 160,400" stroke="#c9c4b6" strokeWidth={3} />
    </svg>
  )
}

export const OlyaPeek = memo(OlyaPeekBase)

// ─── Арт экрана смерти: Оля с ложкой и «погибшая от кринжа» жаба ─────────────

function starPoints(cx: number, cy: number, spikes: number, outerR: number, innerR: number): string {
  const pts: string[] = []
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR
    const a = (Math.PI * i) / spikes - Math.PI / 2
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`)
  }
  return pts.join(' ')
}

function FrogDeathSceneBase({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 1200 675" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="fd-water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#082e2a" />
          <stop offset="50%" stopColor="#0c4a42" />
          <stop offset="100%" stopColor="#051f1c" />
        </linearGradient>
        <radialGradient id="fd-vignette" cx="50%" cy="46%" r="70%">
          <stop offset="50%" stopColor="#02110f" stopOpacity="0" />
          <stop offset="100%" stopColor="#02110f" stopOpacity="0.7" />
        </radialGradient>
        <radialGradient id="fs-glow2">
          <stop offset="0%" stopColor="#ffe9a3" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#ffe9a3" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="1200" height="675" fill="url(#fd-water)" />
      <path d="M 0,0 L 1200,0 L 1200,70 C 1080,96 960,60 840,80 C 720,100 600,56 480,74 C 360,92 240,58 120,78 L 0,84 Z" fill="#041c19" opacity={0.85} />

      {/* кувшинки */}
      <ellipse cx={450} cy={500} rx={200} ry={80} fill="#132f27" opacity={0.6} />
      <g transform="translate(450 495) rotate(8)">
        <ellipse rx={185} ry={74} fill="#27714f" stroke="#173f2d" strokeWidth={3} />
        <path d="M 0,0 L 165,-24 L 148,34 Z" fill="#0f3526" opacity={0.5} />
      </g>
      <LilyPad x={120} y={560} r={86} rot={25} tone="#215e44" />
      <LilyPad x={1060} y={590} r={92} rot={-20} tone="#215e44" />
      <Lotus x={95} y={600} s={0.9} />

      {/* камыши по краям */}
      <Reed x={60} baseY={675} h={300} lean={26} />
      <Reed x={140} baseY={675} h={230} lean={-16} />
      <Reed x={1140} baseY={675} h={290} lean={-30} />
      <Reed x={1060} baseY={675} h={220} lean={18} head={false} />

      {/* ── Головастик-жаба с party-шляпкой (слева от панели) ── */}
      <g transform="translate(395 385)">
        <g transform="rotate(-4)" className="frog-breathe">
          <ellipse cx={-72} cy={58} rx={36} ry={27} fill="#b5763a" stroke={OUTLINE} strokeWidth={4} />
          <ellipse cx={72} cy={58} rx={36} ry={27} fill="#b5763a" stroke={OUTLINE} strokeWidth={4} />
          <path d="M -92,26 C -92,-32 -56,-94 0,-94 C 56,-94 92,-32 92,26 C 92,80 54,92 0,92 C -54,92 -92,80 -92,26 Z" fill="#d89a55" stroke={OUTLINE} strokeWidth={5} />
          <ellipse cx={0} cy={44} rx={54} ry={38} fill="#f2dcab" />
          <ellipse cx={-60} cy={-4} rx={13} ry={8} fill="#b5763a" opacity={0.75} />
          <ellipse cx={62} cy={6} rx={11} ry={7} fill="#b5763a" opacity={0.75} />
          {/* глаза-спирали */}
          <circle cx={-40} cy={-88} r={29} fill="#d89a55" stroke={OUTLINE} strokeWidth={5} />
          <circle cx={40} cy={-88} r={29} fill="#d89a55" stroke={OUTLINE} strokeWidth={5} />
          <circle cx={-40} cy={-88} r={16} fill="#ffffff" />
          <circle cx={40} cy={-88} r={16} fill="#ffffff" />
          <path d="M -40,-96 C -46,-96 -46,-84 -38,-84 C -32,-84 -32,-92 -38,-92" stroke="#23262e" strokeWidth={2.6} fill="none" strokeLinecap="round" />
          <path d="M 40,-96 C 34,-96 34,-84 42,-84 C 48,-84 48,-92 42,-92" stroke="#23262e" strokeWidth={2.6} fill="none" strokeLinecap="round" />
          {/* высунутый язычок */}
          <ellipse cx={0} cy={-24} rx={10} ry={6} fill="#e07a7a" stroke="#b25454" strokeWidth={2} />
          {/* шляпка */}
          <g transform="translate(-14 -150) rotate(-10)">
            <path d="M -20,44 L 4,-6 L -42,10 Z" fill="#f2a0c8" stroke="#c97aa2" strokeWidth={3} strokeLinejoin="round" />
            <circle cx={4} cy={-8} r={8} fill="#f7c6dd" />
            <circle cx={-14} cy={16} r={3.4} fill="#f7c6dd" />
            <circle cx={-22} cy={30} r={3} fill="#f7c6dd" />
          </g>
        </g>
        {/* капли паники */}
        <path d="M -108,-110 C -114,-98 -110,-90 -102,-92 C -96,-94 -96,-104 -100,-112 Z" fill="#bfe3f2" />
        <path d="M 116,-96 C 122,-84 118,-76 110,-78 C 104,-80 104,-90 108,-98 Z" fill="#bfe3f2" />
        <path d="M 96,-146 C 104,-140 106,-132 100,-128" stroke="#d9fff2" strokeWidth={4} fill="none" strokeLinecap="round" />
        <path d="M -104,-150 C -112,-144 -114,-136 -108,-132" stroke="#d9fff2" strokeWidth={4} fill="none" strokeLinecap="round" />
      </g>

      {/* ── Оля с ложкой (справа) ── */}
      <g transform="translate(840 340)">
        <g transform="rotate(6)">
          {/* халат */}
          <path d="M 20,335 L 20,262 C 20,222 44,206 80,198 L 96,194 L 148,194 L 164,198 C 200,206 224,222 224,262 L 224,335 Z" fill="#f4f2ea" stroke="#b9b5a8" strokeWidth={3} />
          <path d="M 96,194 C 104,214 114,220 122,230 C 130,220 140,214 148,194" fill="#2b2b33" />
          {/* рука с ложкой */}
          <path d="M 30,236 C -14,220 -60,196 -96,168" stroke="#f4f2ea" strokeWidth={26} fill="none" strokeLinecap="round" />
          <path d="M 30,236 C -14,220 -60,196 -96,168" stroke="#ddd8c9" strokeWidth={10} fill="none" strokeLinecap="round" opacity={0.5} />
          <circle cx={-100} cy={166} r={17} fill="#f6d9be" stroke="#a5744a" strokeWidth={2.5} />
          {/* ложка */}
          <g transform="translate(-108 160) rotate(-38)">
            <rect x={-7} y={-6} width={14} height={140} rx={7} fill="#c3cad2" stroke="#8f99a3" strokeWidth={2.5} />
            <ellipse cx={0} cy={-46} rx={34} ry={42} fill="#c3cad2" stroke="#8f99a3" strokeWidth={3} />
            <ellipse cx={0} cy={-46} rx={24} ry={32} fill="#9fb46a" />
            <ellipse cx={-6} cy={-52} rx={8} ry={10} fill="#b3c47c" />
          </g>
          {/* шея и голова */}
          <rect x={104} y={168} width={34} height={38} fill="#f0d0b2" stroke="#a5744a" strokeWidth={2.5} />
          <ellipse cx={121} cy={104} rx={82} ry={92} fill="#f6d9be" stroke="#a5744a" strokeWidth={3} />
          <ellipse cx={121} cy={70} rx={94} ry={72} fill="#3a2a21" />
          <path d="M 40,90 C 28,150 36,180 58,192 C 44,156 48,118 58,92 Z" fill="#3a2a21" />
          <path d="M 202,90 C 214,150 206,180 184,192 C 198,156 194,118 184,92 Z" fill="#3a2a21" />
          <path d="M 40,72 C 44,10 198,10 202,72 C 184,46 158,36 121,36 C 84,36 58,46 40,72 Z" fill="#46331f" />
          <path d="M 36,56 C 54,-14 188,-14 206,56 C 196,16 166,-4 121,-4 C 76,-4 46,16 36,56 Z" fill="#17171d" />
          <circle cx={70} cy={30} r={4} fill="#ffffff" opacity={0.85} />
          <circle cx={98} cy={14} r={4} fill="#ffffff" opacity={0.85} />
          <circle cx={126} cy={4} r={4} fill="#ffffff" opacity={0.85} />
          <circle cx={154} cy={14} r={4} fill="#ffffff" opacity={0.85} />
          <circle cx={180} cy={32} r={4} fill="#ffffff" opacity={0.85} />
          {/* хитрые брови и глаза */}
          <path d="M 70,88 L 100,98" stroke="#2a1c14" strokeWidth={6.5} strokeLinecap="round" />
          <path d="M 172,88 L 142,98" stroke="#2a1c14" strokeWidth={6.5} strokeLinecap="round" />
          <ellipse cx={85} cy={116} rx={16} ry={12} fill="#ffffff" stroke="#7c5a3a" strokeWidth={2} />
          <ellipse cx={157} cy={116} rx={16} ry={12} fill="#ffffff" stroke="#7c5a3a" strokeWidth={2} />
          <circle cx={93} cy={118} r={6.5} fill="#4a2f1d" />
          <circle cx={149} cy={118} r={6.5} fill="#4a2f1d" />
          {/* огромная улыбка */}
          <path d="M 62,146 C 90,190 152,190 180,146 C 176,182 148,196 121,196 C 94,196 66,182 62,146 Z" fill="#7e2a2a" stroke="#571c1c" strokeWidth={3} />
          <path d="M 67,150 Q 121,182 175,150 L 173,162 Q 121,194 69,162 Z" fill="#ffffff" />
          <path d="M 95,164 L 95,177 M 121,169 L 121,182 M 147,164 L 147,177" stroke="#d9c9c0" strokeWidth={2.2} />
          <ellipse cx={66} cy={140} rx={13} ry={7} fill="#e8927c" opacity={0.4} />
          <ellipse cx={176} cy={140} rx={13} ry={7} fill="#e8927c" opacity={0.4} />
        </g>
      </g>

      {/* комик-всплески */}
      <g transform="rotate(-8 240 170)">
        <polygon points={starPoints(240, 170, 11, 88, 56)} fill="#ffd23f" stroke="#d9a318" strokeWidth={4} strokeLinejoin="round" />
        <text x={240} y={186} textAnchor="middle" fontSize={44} fontWeight={900} fill="#7e2a2a">ААА!</text>
      </g>
      <g transform="rotate(7 960 140)">
        <polygon points={starPoints(960, 140, 11, 96, 60)} fill="#fff1f1" stroke="#d98aa8" strokeWidth={4} strokeLinejoin="round" />
        <text x={960} y={156} textAnchor="middle" fontSize={42} fontWeight={900} fill="#c2347a">КРИНЖ!</text>
      </g>

      {/* светлячки и виньетка */}
      <g transform="translate(360 120)">
        <circle r={26} fill="url(#fs-glow2)" />
        <circle r={5} fill="#ffe9a3" />
      </g>
      <g transform="translate(760 90)">
        <circle r={22} fill="url(#fs-glow2)" />
        <circle r={4.4} fill="#ffe9a3" />
      </g>
      <rect width="1200" height="675" fill="url(#fd-vignette)" />
    </svg>
  )
}

export const FrogDeathScene = memo(FrogDeathSceneBase)
