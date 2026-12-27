// ─── Демо-экзамен юнита: Юнит 1 «el hijo, la hija — Masculino, femenino (1)» ───
// 4 секции × пул 10 вопросов, на попытке берётся 9 (итого 36 вопросов).
// Пороги: аудирование 5/9, чтение/лексика/грамматика 6/9, общий 80% (29/36).
// Аудирование — без mp3: озвучка через синтез речи (audioText, es-ES).
// Учитель может править/пополнять пулы во вкладке «🎓 Экзамен» страницы юнита.
//
// Запуск: DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/custom bun scripts/seed-unit1-exam.mjs

const UNIT_ID = process.argv[2] || 'cmy5ibehy001cnb400c30c1pb'

const { PrismaClient } = await import('@prisma/client')
const db = new PrismaClient()

let n = 0
const q = (prompt, mode, options, answer, extra = {}) => ({
  id: `u1_${++n}_${Math.random().toString(36).slice(2, 7)}`,
  prompt,
  passage: '',
  audioUrl: '',
  audioText: '',
  mode,
  options,
  answer,
  explanation: '',
  ...extra,
})

const sections = [
  // ═══ АУДИРОВАНИЕ: услышал слово/число/фразу → выбрал или написал ═══
  {
    key: 'listening',
    pick: 9,
    minCorrect: 5,
    questions: [
      q('Что вы услышали?', 'choice', ['hijo', 'hija', 'hola'], 'hija', { audioText: 'hija' }),
      q('Какое число вы услышали?', 'choice', ['siete', 'sesenta', 'dieciséis'], 'dieciséis', { audioText: 'dieciséis' }),
      q('Что вы услышали? Напишите слово цифрами.', 'text', [], 'uno', { audioText: 'uno' }),
      q('Какую фразу вы услышали?', 'choice', ['buenos días', 'buenas noches', 'hasta luego'], 'buenas noches', { audioText: 'buenas noches' }),
      q('Кого вы услышали?', 'choice', ['camarero', 'camarera'], 'camarera', { audioText: 'camarera' }),
      q('Какое число вы услышали? Напишите цифрами.', 'text', [], 'tres', { audioText: 'tres' }),
      q('Что вы услышали?', 'choice', ['padre', 'madre'], 'madre', { audioText: 'madre' }),
      q('Какую фразу вы услышали?', 'choice', ['mucho gusto', 'buenas tardes', 'adiós'], 'mucho gusto', { audioText: 'mucho gusto' }),
      q('Что вы услышали?', 'choice', ['niño', 'niña'], 'niña', { audioText: 'niña' }),
      q('Какое число вы услышали? Напишите цифрами.', 'text', [], 'cuatro', { audioText: 'cuatro' }),
    ],
  },
  // ═══ ЧТЕНИЕ: вывески, диалоги, объявления → вопросы на понимание ═══
  {
    key: 'reading',
    pick: 9,
    minCorrect: 6,
    questions: [
      q('Что продают в объявлении?', 'choice', ['квартиру в центре', 'машину', 'телефон'], 'квартиру в центре', { passage: 'SE VENDE piso en el centro. Llamar al 666 123 456.' }),
      q('Кого ищет ресторан «La Paz»?', 'choice', ['повара-мужчину', 'повариху', 'официантку'], 'повариху', { passage: 'SE BUSCA cocinera para restaurante La Paz.' }),
      q('Кто отвечает в диалоге?', 'choice', ['мать Аны', 'дочь Аны', 'отец Аны'], 'мать Аны', { passage: '—¿Es usted la madre de Ana?\n—Sí, soy su madre.' }),
      q('Когда открыто заведение?', 'choice', ['с 9 до 18', 'с 18 до 9', 'всегда закрыто'], 'с 9 до 18', { passage: 'Peluquería Ana — Abierto de 9 a 18' }),
      q('Кого просят в диалоге?', 'choice', ['официантку', 'официанта', 'повара'], 'официантку', { passage: '—¿El camarero o la camarera?\n—La camarera, por favor.' }),
      q('Что можно сделать по объявлению?', 'choice', ['арендовать машину на дни', 'купить машину', 'продать машину'], 'арендовать машину на дни', { passage: 'SE ALQUILA coche por días. Precio: 40 euros/día.' }),
      q('Сколько лет сыну?', 'choice', ['шесть', 'восемь', 'неизвестно'], 'восемь', { passage: '—Mi hija tiene seis años.\n—¿Y tu hijo?\n—Ocho.' }),
      q('Что верно по объявлению?', 'choice', ['аптека закрыта вечером', 'аптека открыта круглосуточно', 'это не аптека'], 'аптека закрыта вечером', { passage: 'Farmacia Central — Cerrado por la tarde' }),
      q('Кто на фото по словам собеседника?', 'choice', ['сын', 'отец', 'муж'], 'сын', { passage: '—¿Es el padre o el hijo?\n—Es el hijo, es muy joven.' }),
      q('Сколько платят по акции?', 'choice', ['за одну футболку — цену двух', 'за две футболки — цену одной', 'две футболки бесплатно'], 'за две футболки — цену одной', { passage: 'OFERTA: dos camisetas por el precio de una' }),
    ],
  },
  // ═══ ЛЕКСИКА: перевод, синонимы, род, коллокации ═══
  {
    key: 'vocabulary',
    pick: 9,
    minCorrect: 6,
    questions: [
      q('Как переводится «la hija»?', 'text', [], 'дочь|дочка'),
      q('Перевод «мать»?', 'choice', ['el padre', 'la madre', 'el hijo'], 'la madre'),
      q('Противоположность «el hombre» — это…', 'choice', ['la mujer', 'el niño', 'el padre'], 'la mujer'),
      q('«Повар (о женщине)» — это…', 'choice', ['el cocinero', 'la cocinera', 'la cocinero'], 'la cocinera'),
      q('Как переводится «la dependienta»?', 'text', [], 'продавщица'),
      q('Выберите слово «сын»', 'choice', ['la hija', 'el hijo', 'la madre'], 'el hijo'),
      q('«Девочка» по-испански — …', 'choice', ['el niño', 'la niña', 'la mujer'], 'la niña'),
      q('Перевод «мужчина»?', 'text', [], 'hombre'),
      q('Какой артикль у слова «официантка»?', 'choice', ['el', 'la', 'los'], 'la'),
      q('Пара к слову «el padre» — это…', 'choice', ['la madre', 'la padre', 'el madre'], 'la madre'),
    ],
  },
  // ═══ ГРАММАТИКА: формы, артикли, род, множественное число ═══
  {
    key: 'grammar',
    pick: 9,
    minCorrect: 6,
    questions: [
      q('El hijo de María ___ alto.', 'choice', ['es', 'son', 'estamos'], 'es'),
      q('___ mujer habla con el camarero.', 'choice', ['La', 'El', 'Los'], 'La'),
      q('Это моя дочь: «Es mi ___». Напишите слово.', 'text', [], 'hija'),
      q('Женский род от «cocinero» — cociner…', 'choice', ['-o', '-a', '-as'], '-a'),
      q('El dependiente habla con ___ clienta.', 'choice', ['la', 'el', 'los'], 'la'),
      q('Множественное число: «el niño» →', 'choice', ['los niños', 'las niños', 'el niños'], 'los niños'),
      q('¿___ usted la madre de Ana?', 'choice', ['Es', 'Son', 'Soy'], 'Es'),
      q('Nosotros ___ amigos.', 'choice', ['somos', 'sois', 'son'], 'somos'),
      q('«camiseta» — какой артикль?', 'choice', ['la', 'el', 'lo'], 'la'),
      q('Ella ___ camarera. Напишите глагол.', 'text', [], 'es'),
    ],
  },
]

await db.unitExam.upsert({
  where: { unitId: UNIT_ID },
  create: {
    unitId: UNIT_ID,
    title: 'Экзамен: Masculino, femenino',
    description: 'Слова и грамматика юнита 1: род существительных, семья, профессии. 36 вопросов: аудирование, чтение, лексика, грамматика.',
    passPercent: 80,
    sections,
  },
  update: { title: 'Экзамен: Masculino, femenino', passPercent: 80, sections },
})
console.log(`✓ демо-экзамен создан/обновлён для юнита ${UNIT_ID} (пул: 4 секции × 10 вопросов, на попытке 9)`)
await db.$disconnect()
