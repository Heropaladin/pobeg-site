// ─── Rich-текст шагов урока: санитизация HTML ─────────────────────────────────
// Word-подобный редактор текста (rich-text-editor.tsx) работает на contentEditable
// и отдаёт HTML. Прежде чем положить HTML в БД шага и показать ученику, приводим
// его к безопасному белому списку тегов и стилей: убираем скрипты, обработчики
// событий и посторонние атрибуты, разрешаем только форматирование текста.

const ALLOWED_TAGS = new Set([
  'P',
  'BR',
  'B',
  'STRONG',
  'I',
  'EM',
  'U',
  'S',
  'STRIKE',
  'DEL',
  'SPAN',
  'UL',
  'OL',
  'LI',
  'DIV',
  'CODE',
])

// Стилевые свойства, которые переживут санитизацию (заливка и цвет текста)
const ALLOWED_STYLE_PROPS = new Set(['color', 'background-color'])

const HEX_RE = /^#[0-9a-fA-F]{3,8}$/
const RGB_RE = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(,\s*[\d.]+\s*)?\)$/
const NAMED_COLORS = new Set([
  'transparent',
  'black',
  'white',
  'gray',
  'grey',
  'silver',
  'red',
  'crimson',
  'darkred',
  'orange',
  'darkorange',
  'gold',
  'yellow',
  'greenyellow',
  'lime',
  'limegreen',
  'green',
  'darkgreen',
  'teal',
  'cyan',
  'aqua',
  'skyblue',
  'deepskyblue',
  'dodgerblue',
  'blue',
  'navy',
  'purple',
  'rebeccapurple',
  'violet',
  'magenta',
  'pink',
  'deeppink',
  'hotpink',
  'brown',
  'chocolate',
  'sandybrown',
  'beige',
  'ivory',
  'lightyellow',
  'lightgreen',
  'lightblue',
  'lightgray',
  'lightgrey',
  'lightpink',
  'lightsalmon',
  'aliceblue',
  'mintcream',
  'honeydew',
  'cornsilk',
  'lavender',
  'thistle',
  'plum',
  'orchid',
  'salmon',
  'tomato',
  'coral',
  'indianred',
  'khaki',
  'olive',
  'darkblue',
  'midnightblue',
  'indigo',
  'maroon',
  'firebrick',
  'seagreen',
  'mediumseagreen',
  'springgreen',
  'turquoise',
  'royalblue',
  'steelblue',
  'cadetblue',
  'palegreen',
  'wheat',
  'moccasin',
  'peachpuff',
  'papayawhip',
])

function sanitizeColorValue(raw: string): string | null {
  const v = raw.trim().toLowerCase()
  if (!v) return null
  if (HEX_RE.test(v)) return v
  const rgb = RGB_RE.exec(v)
  if (rgb) {
    const [r, g, b] = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
    if ([r, g, b].every((n) => n <= 255)) return v
    return null
  }
  if (NAMED_COLORS.has(v)) return v
  return null
}

/** style="color:…;background-color:…" → только разрешённые свойства с валидными цветами */
function sanitizeStyle(raw: string): string {
  if (!raw) return ''
  const kept: string[] = []
  for (const decl of raw.split(';')) {
    const idx = decl.indexOf(':')
    if (idx <= 0) continue
    const prop = decl.slice(0, idx).trim().toLowerCase()
    const value = decl.slice(idx + 1).trim()
    if (!ALLOWED_STYLE_PROPS.has(prop)) continue
    const color = sanitizeColorValue(value)
    if (color) kept.push(`${prop}: ${color}`)
  }
  return kept.join('; ')
}

// Теги, которые нельзя оставлять даже частично (вместе с содержимым)
const DROP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'LINK',
  'META',
  'BASE',
  'FORM',
  'INPUT',
  'BUTTON',
  'SELECT',
  'TEXTAREA',
  'AUDIO',
  'VIDEO',
  'IMG',
  'SVG',
  'TEMPLATE',
])

function sanitizeElement(el: Element): Element | null {
  const tag = el.tagName
  if (!ALLOWED_TAGS.has(tag)) return null
  const mapped = tag === 'STRIKE' || tag === 'DEL' ? 'S' : tag
  const out = document.createElement(mapped)
  // Классы/обработчики не переносим; для контейнеров текста сохраняем цвет/заливку
  const style = sanitizeStyle(el.getAttribute('style') ?? '')
  if (style) out.setAttribute('style', style)
  return out
}

/**
 * Чистит HTML из редактора: белый список тегов, только color/background-color
 * из инлайн-стилей, текстовые узлы сохраняются, посторонние теги раскрываются
 * (остаётся их содержимое). Возвращает строку для innerHTML.
 */
export function sanitizeRichHtml(html: string): string {
  if (!html || !html.trim()) return ''
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const out = document.createElement('div')

  const copy = (from: Node, to: Node) => {
    for (const child of Array.from(from.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        to.appendChild(document.createTextNode(child.textContent ?? ''))
        continue
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue
      const el = child as Element
      const tag = el.tagName
      if (DROP_TAGS.has(tag)) continue
      const clean = sanitizeElement(el)
      if (clean) {
        to.appendChild(clean)
        copy(el, clean)
      } else {
        // Посторонний тег (например h1, font, a) — раскрываем, содержимое остаётся
        copy(el, to)
      }
    }
  }

  copy(doc.body, out)
  return out.innerHTML
}
