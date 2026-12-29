// ─── Автоподсказка перевода для тренажёра времён ──────────────────────────────
// Учитель вводит русское предложение («я работаю»), выбирает время и тип —
// приложение строит вариант ответа по формуле времени («I'm working»).
// Это ИМЕННО подсказка: словарь покрывает ходовые глаголы и слова, всё
// остальное учитель правит руками перед сохранением карточки.

import type { SentenceType, TenseKey } from './tenses'

// Русские формы глагола (инф. + я/ты/он(она)/мы/вы/они + прош. м/ср/ж/мн) → английский глагол
const RU_VERB_FORMS: Record<string, string> = {}

function addVerb(en: string, forms: string[]): void {
  for (const f of forms) RU_VERB_FORMS[f] = en
}

addVerb('work', ['работать', 'работаю', 'работаешь', 'работает', 'работаем', 'работаете', 'работают', 'работал', 'работала', 'работало', 'работали'])
addVerb('live', ['жить', 'живу', 'живёшь', 'живет', 'живёт', 'живем', 'живём', 'живете', 'живёте', 'живут', 'жил', 'жила', 'жило', 'жили'])
addVerb('read', ['читать', 'читаю', 'читаешь', 'читает', 'читаем', 'читаете', 'читают', 'читал', 'читала', 'читало', 'читали'])
addVerb('write', ['писать', 'пишу', 'пишешь', 'пишет', 'пишем', 'пишете', 'пишут', 'писал', 'писала', 'писало', 'писали'])
addVerb('speak', ['говорить', 'говорю', 'говоришь', 'говорит', 'говорим', 'говорите', 'говорят', 'говорил', 'говорила', 'говорило', 'говорили'])
addVerb('say', ['сказать', 'скажу', 'скажешь', 'скажет', 'скажем', 'скажете', 'скажут', 'сказал', 'сказала', 'сказало', 'сказали'])
addVerb('know', ['знать', 'знаю', 'знаешь', 'знает', 'знаем', 'знаём', 'знаете', 'знают', 'знал', 'знала', 'знало', 'знали'])
addVerb('think', ['думать', 'думаю', 'думаешь', 'думает', 'думаем', 'думаете', 'думают', 'думал', 'думала', 'думало', 'думали'])
addVerb('want', ['хотеть', 'хочу', 'хочешь', 'хочет', 'хотим', 'хотите', 'хотят', 'хотел', 'хотела', 'хотело', 'хотели'])
addVerb('love', ['любить', 'люблю', 'любишь', 'любит', 'любим', 'любите', 'любят', 'любил', 'любила', 'любило', 'любили'])
addVerb('like', ['нравиться', 'нравится', 'нравимся', 'нравитесь', 'нравятся', 'нравился', 'нравилась'])
addVerb('do', ['делать', 'делаю', 'делаешь', 'делает', 'делаем', 'делаете', 'делают', 'делал', 'делала', 'делало', 'делали'])
addVerb('go', ['идти', 'иду', 'идёшь', 'идет', 'идёт', 'идем', 'идём', 'идете', 'идёте', 'идут', 'шел', 'шёл', 'шла', 'шло', 'шли'])
addVerb('go', ['ходить', 'хожу', 'ходишь', 'ходит', 'ходим', 'ходите', 'ходят', 'ходил', 'ходила', 'ходило', 'ходили'])
addVerb('drive', ['ехать', 'еду', 'едешь', 'едет', 'едем', 'едете', 'едут', 'ехал', 'ехала', 'ехало', 'ехали'])
addVerb('eat', ['есть', 'ем', 'ешь', 'ест', 'едим', 'едите', 'едят', 'ел', 'ела', 'ело', 'ели'])
addVerb('drink', ['пить', 'пью', 'пьешь', 'пьёт', 'пьем', 'пьём', 'пьете', 'пьют', 'пил', 'пила', 'пило', 'пили'])
addVerb('sleep', ['спать', 'сплю', 'спишь', 'спит', 'спим', 'спите', 'спят', 'спал', 'спала', 'спало', 'спали'])
addVerb('play', ['играть', 'играю', 'играешь', 'играет', 'играем', 'играете', 'играют', 'играл', 'играла', 'играло', 'играли'])
addVerb('learn', ['учить', 'учу', 'учишь', 'учит', 'учим', 'учите', 'учат', 'учил', 'учила', 'учило', 'учили'])
addVerb('learn', ['учиться', 'учусь', 'учишься', 'учится', 'учимся', 'учитесь', 'учатся', 'учился', 'училась', 'училось', 'учились'])
addVerb('watch', ['смотреть', 'смотрю', 'смотришь', 'смотрит', 'смотрим', 'смотрите', 'смотрят', 'смотрел', 'смотрела', 'смотрело', 'смотрели'])
addVerb('listen', ['слушать', 'слушаю', 'слушаешь', 'слушает', 'слушаем', 'слушаете', 'слушают', 'слушал', 'слушала', 'слушало', 'слушали'])
addVerb('hear', ['слышать', 'слышу', 'слышишь', 'слышит', 'слышим', 'слышите', 'слышат', 'слышал', 'слышала', 'слышало', 'слышали'])
addVerb('see', ['видеть', 'вижу', 'видишь', 'видит', 'видим', 'видите', 'видят', 'видел', 'видела', 'видело', 'видели'])
addVerb('buy', ['покупать', 'покупаю', 'покупаешь', 'покупает', 'покупаем', 'покупаете', 'покупают', 'покупал', 'покупала', 'покупало', 'покупали'])
addVerb('buy', ['купить', 'куплю', 'купишь', 'купит', 'купим', 'купите', 'купят', 'купил', 'купила', 'купило', 'купили'])
addVerb('sell', ['продавать', 'продаю', 'продаёшь', 'продает', 'продаёт', 'продаем', 'продаём', 'продаете', 'продаёте', 'продают', 'продавал', 'продавала', 'продавало', 'продавали'])
addVerb('open', ['открывать', 'открываю', 'открываешь', 'открывает', 'открываем', 'открываете', 'открывают', 'открывал', 'открывала', 'открывало', 'открывали'])
addVerb('open', ['открыть', 'открою', 'откроешь', 'откроет', 'откроем', 'откроете', 'откроют', 'открыл', 'открыла', 'открыло', 'открыли'])
addVerb('close', ['закрывать', 'закрываю', 'закрываешь', 'закрывает', 'закрываем', 'закрываете', 'закрывают', 'закрывал', 'закрывала', 'закрывало', 'закрывали'])
addVerb('close', ['закрыть', 'закрою', 'закроешь', 'закроет', 'закроем', 'закроете', 'закроют', 'закрыл', 'закрыла', 'закрыло', 'закрыли'])
addVerb('run', ['бежать', 'бегу', 'бежишь', 'бежит', 'бежим', 'бежите', 'бегут', 'бежал', 'бежала', 'бежало', 'бежали'])
addVerb('swim', ['плавать', 'плаваю', 'плаваешь', 'плавает', 'плаваем', 'плаваете', 'плавают', 'плавал', 'плавала', 'плавало', 'плавали'])
addVerb('fly', ['летать', 'летаю', 'летаешь', 'летает', 'летаем', 'летаете', 'летают', 'летал', 'летала', 'летало', 'летали'])
addVerb('wait', ['ждать', 'жду', 'ждешь', 'ждёшь', 'ждет', 'ждёт', 'ждем', 'ждём', 'ждете', 'ждёте', 'ждут', 'ждал', 'ждала', 'ждало', 'ждали'])
addVerb('help', ['помогать', 'помогаю', 'помогаешь', 'помогает', 'помогаем', 'помогаете', 'помогают', 'помогал', 'помогала', 'помогало', 'помогали'])
addVerb('call', ['звонить', 'звоню', 'звонишь', 'звонит', 'звоним', 'звоните', 'звонят', 'звонил', 'звонила', 'звонило', 'звонили'])
addVerb('answer', ['отвечать', 'отвечаю', 'отвечаешь', 'отвечает', 'отвечаем', 'отвечаете', 'отвечают', 'отвечал', 'отвечала', 'отвечало', 'отвечали'])
addVerb('ask', ['спрашивать', 'спрашиваю', 'спрашиваешь', 'спрашивает', 'спрашиваем', 'спрашиваете', 'спрашивают', 'спрашивал', 'спрашивала', 'спрашивало', 'спрашивали'])
addVerb('explain', ['объяснять', 'объясняю', 'объясняешь', 'объясняет', 'объясняем', 'объясняете', 'объясняют', 'объяснял', 'объясняла', 'объясняло', 'объясняли'])
addVerb('understand', ['понимать', 'понимаю', 'понимаешь', 'понимает', 'понимаем', 'понимаете', 'понимают', 'понимал', 'понимала', 'понимало', 'понимали'])
addVerb('forget', ['забывать', 'забываю', 'забываешь', 'забывает', 'забываем', 'забываете', 'забывают', 'забывал', 'забывала', 'забывало', 'забывали'])
addVerb('remember', ['помнить', 'помню', 'помнишь', 'помнит', 'помним', 'помните', 'помнят', 'помнил', 'помнила', 'помнило', 'помнили'])
addVerb('find', ['находить', 'нахожу', 'находишь', 'находит', 'находим', 'находите', 'находят', 'находил', 'находила', 'находило', 'находили'])
addVerb('lose', ['терять', 'теряю', 'теряешь', 'теряет', 'теряем', 'теряете', 'теряют', 'терял', 'теряла', 'теряло', 'теряли'])
addVerb('take', ['брать', 'беру', 'берешь', 'берёшь', 'берет', 'берёт', 'берем', 'берём', 'берете', 'берёте', 'берут', 'брал', 'брала', 'брало', 'брали'])
addVerb('give', ['давать', 'даю', 'даешь', 'даёшь', 'дает', 'даёт', 'даем', 'даём', 'даете', 'даёте', 'дают', 'давал', 'давала', 'давало', 'давали'])
addVerb('start', ['начинать', 'начинаю', 'начинаешь', 'начинает', 'начинаем', 'начинаете', 'начинают', 'начинал', 'начинала', 'начинало', 'начинали'])
addVerb('finish', ['заканчивать', 'заканчиваю', 'заканчиваешь', 'заканчивает', 'заканчиваем', 'заканчиваете', 'заканчивают', 'заканчивал', 'заканчивала', 'заканчивало', 'заканчивали'])
addVerb('continue', ['продолжать', 'продолжаю', 'продолжаешь', 'продолжает', 'продолжаем', 'продолжаете', 'продолжают', 'продолжал', 'продолжала', 'продолжало', 'продолжали'])
addVerb('change', ['менять', 'меняю', 'меняешь', 'меняет', 'меняем', 'меняете', 'меняют', 'менял', 'меняла', 'меняло', 'меняли'])
addVerb('wash', ['мыть', 'мою', 'моешь', 'моёшь', 'моет', 'моём', 'моем', 'моём', 'моете', 'моёте', 'моют', 'мыл', 'мыла', 'мыло', 'мыли'])
addVerb('clean', ['чистить', 'чищу', 'чистишь', 'чистит', 'чистим', 'чистите', 'чистят', 'чистил', 'чистила', 'чистило', 'чистили'])
addVerb('cook', ['готовить', 'готовлю', 'готовишь', 'готовит', 'готовим', 'готовите', 'готовят', 'готовил', 'готовила', 'готовило', 'готовили'])
addVerb('walk', ['гулять', 'гуляю', 'гуляешь', 'гуляет', 'гуляем', 'гуляем', 'гуляет', 'гуляете', 'гуляют', 'гулял', 'гуляла', 'гуляло', 'гуляли'])
addVerb('rest', ['отдыхать', 'отдыхаю', 'отдыхаешь', 'отдыхает', 'отдыхаем', 'отдыхаете', 'отдыхают', 'отдыхал', 'отдыхала', 'отдыхало', 'отдыхали'])
addVerb('arrive', ['приезжать', 'приезжаю', 'приезжаешь', 'приезжает', 'приезжаем', 'приезжаете', 'приезжают', 'приезжал', 'приезжала', 'приезжало', 'приезжали'])
addVerb('return', ['возвращаться', 'возвращаюсь', 'возвращаешься', 'возвращается', 'возвращаемся', 'возвращаетесь', 'возвращаются', 'возвращался', 'возвращалась'])
addVerb('come', ['приходить', 'прихожу', 'приходишь', 'приходит', 'приходим', 'приходите', 'приходят', 'приходил', 'приходила', 'приходило', 'приходили'])
addVerb('leave', ['уходить', 'ухожу', 'уходишь', 'уходит', 'уходим', 'уходите', 'уходят', 'уходил', 'уходила', 'уходило', 'уходили'])
addVerb('get up', ['вставать', 'встаю', 'встаешь', 'встаёт', 'встает', 'встаем', 'встаём', 'встаете', 'встают', 'вставал', 'вставала'])
addVerb('go to bed', ['ложиться', 'ложусь', 'ложишься', 'ложится', 'ложимся', 'ложитесь', 'ложатся', 'ложился', 'ложилась'])
addVerb('wake up', ['просыпаться', 'просыпаюсь', 'просыпаешься', 'просыпается', 'просыпаемся', 'просыпаетесь', 'просыпаются', 'просыпался', 'просыпалась'])
addVerb('sit', ['сидеть', 'сижу', 'сидишь', 'сидит', 'сидим', 'сидите', 'сидят', 'сидел', 'сидела', 'сидело', 'сидели'])
addVerb('stand', ['стоять', 'стою', 'стоишь', 'стоит', 'стоим', 'стоите', 'стоят', 'стоял', 'стояла', 'стояло', 'стояли'])
addVerb('lie', ['лежать', 'лежу', 'лежишь', 'лежит', 'лежим', 'лежите', 'лежат', 'лежал', 'лежала', 'лежало', 'лежали'])
addVerb('grow', ['расти', 'расту', 'растёшь', 'растет', 'растёт', 'растем', 'растём', 'растете', 'растут', 'рос', 'росла', 'росло', 'росли'])
addVerb('sing', ['петь', 'пою', 'поешь', 'поет', 'поёт', 'поем', 'поём', 'поете', 'поют', 'пел', 'пела', 'пело', 'пели'])
addVerb('dance', ['танцевать', 'танцую', 'танцуешь', 'танцует', 'танцуем', 'танцуете', 'танцуют', 'танцевал', 'танцевала', 'танцевало', 'танцевали'])
addVerb('draw', ['рисовать', 'рисую', 'рисуешь', 'рисует', 'рисуем', 'рисуете', 'рисуют', 'рисовал', 'рисовала', 'рисовало', 'рисовали'])
addVerb('build', ['строить', 'строю', 'строишь', 'строит', 'строим', 'строите', 'строят', 'строил', 'строила', 'строило', 'строили'])
addVerb('break', ['ломать', 'ломаю', 'ломаешь', 'ломает', 'ломаем', 'ломаете', 'ломают', 'ломал', 'ломала', 'ломало', 'ломали'])
addVerb('fix', ['чинить', 'чиню', 'чинишь', 'чинит', 'чиним', 'чините', 'чинят', 'чинил', 'чинила', 'чинило', 'чинили'])
addVerb('look for', ['искать', 'ищу', 'ищешь', 'ищет', 'ищем', 'ищете', 'ищут', 'искал', 'искала', 'искало', 'искали'])
addVerb('look at', ['смотреть на', 'смотрю на', 'смотришь на', 'смотрит на', 'смотрим на', 'смотрите на', 'смотрят на', 'смотрел на', 'смотрела на'])
addVerb('meet', ['встречать', 'встречаю', 'встречаешь', 'встречает', 'встречаем', 'встречаете', 'встречают', 'встречал', 'встречала', 'встречало', 'встречали'])
addVerb('invite', ['приглашать', 'приглашаю', 'приглашаешь', 'приглашает', 'приглашаем', 'приглашаете', 'приглашают', 'приглашал', 'приглашала'])
addVerb('send', ['отправлять', 'отправляю', 'отправляешь', 'отправляет', 'отправляем', 'отправляете', 'отправляют', 'отправлял', 'отправляла', 'отправляло', 'отправляли'])
addVerb('send', ['посылать', 'посылаю', 'посылаешь', 'посылает', 'посылаем', 'посылаете', 'посылают', 'посылал', 'посылала', 'посылало', 'посылали'])
addVerb('show', ['показывать', 'показываю', 'показываешь', 'показывает', 'показываем', 'показываете', 'показывают', 'показывал', 'показывала'])
addVerb('bring', ['приносить', 'приношу', 'приносишь', 'приносит', 'приносим', 'приносите', 'приносят', 'приносил', 'приносила', 'приносило', 'приносили'])
addVerb('carry', ['нести', 'несу', 'несёшь', 'несет', 'несёт', 'несем', 'несём', 'несете', 'несут', 'нёс', 'несла', 'несло', 'несли'])
addVerb('smile', ['улыбаться', 'улыбаюсь', 'улыбаешься', 'улыбается', 'улыбаемся', 'улыбаетесь', 'улыбаются', 'улыбался', 'улыбалась'])
addVerb('laugh', ['смеяться', 'смеюсь', 'смеёшься', 'смеется', 'смеётся', 'смеемся', 'смеёмся', 'смеетесь', 'смеются', 'смеялся', 'смеялась'])
addVerb('cry', ['плакать', 'плачу', 'плачешь', 'плачет', 'плачем', 'плачете', 'плачут', 'плакал', 'плакала', 'плакало', 'плакали'])
addVerb('smoke', ['курить', 'курю', 'куришь', 'курит', 'курим', 'курите', 'курят', 'курил', 'курила', 'курило', 'курили'])
addVerb('travel', ['путешествовать', 'путешествую', 'путешествуешь', 'путешествует', 'путешествуем', 'путешествуете', 'путешествуют', 'путешествовал', 'путешествовала'])
addVerb('study', ['изучать', 'изучаю', 'изучаешь', 'изучает', 'изучаем', 'изучаете', 'изучают', 'изучал', 'изучала', 'изучало', 'изучали'])
addVerb('teach', ['учить кого-то', 'учу кого-то', 'учишь кого-то', 'учит кого-то', 'учим кого-то', 'учите кого-то', 'учат кого-то'])
addVerb('win', ['выигрывать', 'выигрываю', 'выигрываешь', 'выигрывает', 'выигрываем', 'выигрываете', 'выигрывают', 'выигрывал', 'выигрывала'])
addVerb('lose a game', ['проигрывать', 'проигрываю', 'проигрываешь', 'проигрывает', 'проигрываем', 'проигрываете', 'проигрывают', 'проигрывал', 'проигрывала'])
addVerb('save', ['экономить', 'экономлю', 'экономишь', 'экономит', 'экономим', 'экономите', 'экономят', 'экономил', 'экономила'])
addVerb('spend', ['тратить', 'трачу', 'тратишь', 'тратит', 'тратим', 'тратите', 'тратят', 'тратил', 'тратила', 'тратило', 'тратили'])
addVerb('pay', ['платить', 'плачу', 'платишь', 'платит', 'платим', 'платите', 'платят', 'платил', 'платила', 'платило', 'платили'])
addVerb('count', ['считать', 'считаю', 'считаешь', 'считает', 'считаем', 'считаете', 'считают', 'считал', 'считала', 'считало', 'считали'])
addVerb('translate', ['переводить', 'перевожу', 'переводишь', 'переводит', 'переводим', 'переводите', 'переводят', 'переводил', 'переводила'])

// Неправильные глаголы: base → [V2, V3]
const IRREGULAR: Record<string, [string, string]> = {
  be: ['was', 'been'],
  have: ['had', 'had'],
  do: ['did', 'done'],
  go: ['went', 'gone'],
  come: ['came', 'come'],
  take: ['took', 'taken'],
  make: ['made', 'made'],
  see: ['saw', 'seen'],
  know: ['knew', 'known'],
  get: ['got', 'gotten'],
  give: ['gave', 'given'],
  find: ['found', 'found'],
  think: ['thought', 'thought'],
  tell: ['told', 'told'],
  become: ['became', 'become'],
  leave: ['left', 'left'],
  feel: ['felt', 'felt'],
  put: ['put', 'put'],
  bring: ['brought', 'brought'],
  begin: ['began', 'begun'],
  keep: ['kept', 'kept'],
  hold: ['held', 'held'],
  write: ['wrote', 'written'],
  stand: ['stood', 'stood'],
  hear: ['heard', 'heard'],
  let: ['let', 'let'],
  mean: ['meant', 'meant'],
  meet: ['met', 'met'],
  run: ['ran', 'run'],
  pay: ['paid', 'paid'],
  sit: ['sat', 'sat'],
  speak: ['spoke', 'spoken'],
  lie: ['lay', 'lain'],
  read: ['read', 'read'],
  lead: ['led', 'led'],
  grow: ['grew', 'grown'],
  lose: ['lost', 'lost'],
  fall: ['fell', 'fallen'],
  send: ['sent', 'sent'],
  build: ['built', 'built'],
  understand: ['understood', 'understood'],
  draw: ['drew', 'drawn'],
  break: ['broke', 'broken'],
  spend: ['spent', 'spent'],
  cut: ['cut', 'cut'],
  drive: ['drove', 'driven'],
  buy: ['bought', 'bought'],
  wear: ['wore', 'worn'],
  win: ['won', 'won'],
  eat: ['ate', 'eaten'],
  sleep: ['slept', 'slept'],
  drink: ['drank', 'drunk'],
  swim: ['swam', 'swum'],
  sing: ['sang', 'sung'],
  'wake up': ['woke up', 'woken up'],
  'go to bed': ['went to bed', 'gone to bed'],
  teach: ['taught', 'taught'],
  catch: ['caught', 'caught'],
  fly: ['flew', 'flown'],
  forget: ['forgot', 'forgotten'],
  hide: ['hid', 'hidden'],
  ride: ['rode', 'ridden'],
  shake: ['shook', 'shaken'],
  throw: ['threw', 'thrown'],
  choose: ['chose', 'chosen'],
  'stand up': ['stood up', 'stood up'],
}

// Глаголы с удвоением согласной (-ing/-ed): run → running / running
const DOUBLE_CONSONANT = new Set([
  'run', 'sit', 'swim', 'get', 'put', 'cut', 'hit', 'fit', 'set', 'shut', 'stop', 'plan', 'drop', 'begin', 'travel', 'step', 'jog', 'rob', 'slip', 'rub',
])

// Словарь отдельных слов и коротких фраз (ru → en). Многословные фразы — ПЕРВЫЕ
// (проверяются раньше одиночных слов).
const WORDS: [string, string][] = [
  // фразы-обстоятельства (время/место)
  ['прямо сейчас', 'right now'], ['сейчас', 'now'], ['сегодня', 'today'], ['вчера', 'yesterday'],
  ['завтра', 'tomorrow'], ['каждый день', 'every day'], ['каждое утро', 'every morning'],
  ['на этой неделе', 'this week'], ['в прошлом году', 'last year'], ['в следующем году', 'next year'],
  ['дома', 'at home'], ['на работе', 'at work'], ['в школе', 'at school'], ['в офисе', 'at the office'],
  ['в парке', 'in the park'], ['в магазине', 'in the shop'], ['на кухне', 'in the kitchen'],
  ['уже', 'already'], ['ещё', 'still'], ['все ещё', 'still'], ['снова', 'again'],
  ['всегда', 'always'], ['никогда', 'never'], ['часто', 'often'], ['редко', 'rarely'],
  ['иногда', 'sometimes'], ['обычно', 'usually'], ['скоро', 'soon'], ['позже', 'later'],
  ['здесь', 'here'], ['там', 'there'], ['вместе', 'together'], ['громко', 'loudly'],
  ['тихо', 'quietly'], ['быстро', 'quickly'], ['медленно', 'slowly'], ['хорошо', 'well'],
  ['плохо', 'badly'], ['по-английски', 'in English'], ['вечером', 'in the evening'],
  ['утром', 'in the morning'], ['ночью', 'at night'], ['в данный момент', 'at the moment'],
  ['в это время', 'at this time'], ['в течении часа', 'for an hour'], ['уже два часа', 'for two hours'],
  ['к пятнице', 'by Friday'], ['к утру', 'by morning'], ['до понедельника', 'by Monday'],
  // дни недели: «по субботам» / «в субботу» — частые обстоятельства в упражнениях
  // (жалоба: автоперевод оставлял «по субботам» непереведённым)
  ['по понедельникам', 'on Mondays'], ['по вторникам', 'on Tuesdays'], ['по средам', 'on Wednesdays'],
  ['по четвергам', 'on Thursdays'], ['по пятницам', 'on Fridays'], ['по субботам', 'on Saturdays'],
  ['по воскресеньям', 'on Sundays'], ['по выходным', 'on weekends'],
  ['в понедельник', 'on Monday'], ['во вторник', 'on Tuesday'], ['в среду', 'on Wednesday'],
  ['в четверг', 'on Thursday'], ['в пятницу', 'on Friday'], ['в субботу', 'on Saturday'],
  ['в воскресенье', 'on Sunday'], ['на выходных', 'on the weekend'],
  ['по вечерам', 'in the evenings'], ['по утрам', 'in the mornings'], ['по ночам', 'at night'],
  ['каждый вечер', 'every evening'], ['каждую неделю', 'every week'], ['каждый месяц', 'every month'],
  ['каждый год', 'every year'], ['каждое лето', 'every summer'], ['каждую зиму', 'every winter'],
  ['понедельник', 'Monday'], ['вторник', 'Tuesday'], ['среда', 'Wednesday'], ['четверг', 'Thursday'],
  ['пятница', 'Friday'], ['суббота', 'Saturday'], ['воскресенье', 'Sunday'], ['выходные', 'the weekend'],
  // местоимения
  ['я', 'I'], ['ты', 'you'], ['он', 'he'], ['она', 'she'], ['оно', 'it'], ['мы', 'we'],
  ['вы', 'you'], ['они', 'they'], ['это', 'it'],
  // существительные
  ['книга', 'a book'], ['дом', 'a house'], ['работа', 'work'], ['школа', 'school'],
  ['кофе', 'coffee'], ['чай', 'tea'], ['вода', 'water'], ['еда', 'food'],
  ['письмо', 'a letter'], ['газета', 'a newspaper'], ['песня', 'a song'],
  ['фильм', 'a film'], ['игра', 'a game'], ['мяч', 'a ball'], ['машина', 'a car'],
  ['автобус', 'a bus'], ['поезд', 'a train'], ['самолет', 'a plane'], ['самолёт', 'a plane'],
  ['город', 'a city'], ['улица', 'a street'], ['магазин', 'a shop'], ['парк', 'a park'],
  ['лес', 'a forest'], ['море', 'the sea'], ['река', 'a river'], ['друг', 'a friend'],
  ['брат', 'a brother'], ['сестра', 'a sister'], ['мама', 'mom'], ['папа', 'dad'],
  ['кошка', 'a cat'], ['кот', 'a cat'], ['собака', 'a dog'], ['птица', 'a bird'],
  ['рыба', 'a fish'], ['стол', 'a table'], ['стул', 'a chair'], ['кровать', 'a bed'],
  ['окно', 'a window'], ['дверь', 'a door'], ['комната', 'a room'], ['кухня', 'a kitchen'],
  ['телефон', 'a phone'], ['компьютер', 'a computer'], ['деньги', 'money'],
  ['вопрос', 'a question'], ['ответ', 'an answer'], ['история', 'a story'],
  ['урок', 'a lesson'], ['слово', 'a word'], ['язык', 'a language'], ['время', 'time'],
  ['день', 'a day'], ['ночь', 'night'], ['утро', 'morning'], ['вечер', 'evening'],
  ['неделя', 'a week'], ['месяц', 'a month'], ['год', 'a year'], ['час', 'an hour'],
  ['минута', 'a minute'], ['хлеб', 'bread'], ['молоко', 'milk'], ['яблоко', 'an apple'],
  ['суп', 'soup'], ['салат', 'a salad'], ['торт', 'a cake'], ['музыка', 'music'],
  ['футбол', 'football'], ['новости', 'the news'], ['дождь', 'rain'], ['снег', 'snow'],
  ['солнце', 'the sun'], ['луна', 'the moon'], ['небо', 'the sky'],
  // прилагательные
  ['большой', 'big'], ['маленький', 'small'], ['новый', 'new'], ['старый', 'old'],
  ['хороший', 'good'], ['плохой', 'bad'], ['красивый', 'beautiful'], ['вкусный', 'tasty'],
  ['быстрый', 'fast'], ['медленный', 'slow'], ['холодный', 'cold'], ['горячий', 'hot'],
  ['тёплый', 'warm'], ['теплый', 'warm'], ['чистый', 'clean'], ['грязный', 'dirty'],
  ['весёлый', 'happy'], ['веселый', 'happy'], ['грустный', 'sad'], ['усталый', 'tired'],
  ['голодный', 'hungry'], ['злой', 'angry'], ['умный', 'clever'], ['сильный', 'strong'],
  ['интересный', 'interesting'], ['важный', 'important'], ['лёгкий', 'easy'], ['легкий', 'easy'],
  ['трудный', 'difficult'], ['сложный', 'difficult'], ['мой', 'my'], ['твой', 'your'],
  ['его', 'his'], ['её', 'her'], ['наш', 'our'], ['их', 'their'],
  // предлоги
  ['в', 'in'], ['на', 'on'], ['с', 'with'], ['без', 'without'], ['для', 'for'],
  ['о', 'about'], ['об', 'about'], ['к', 'to'], ['от', 'from'], ['у', 'at'],
  ['после', 'after'], ['до', 'before'], ['между', 'between'], ['под', 'under'],
  ['над', 'above'], ['рядом', 'near'], ['и', 'and'], ['но', 'but'], ['или', 'or'],
  ['очень', 'very'], ['не', "don't"], ['уже нет', 'no more'],
  // вопросительные
  ['что', 'what'], ['где', 'where'], ['когда', 'when'], ['почему', 'why'],
  ['кто', 'who'], ['как', 'how'], ['сколько', 'how much'], ['какой', 'what'],
]

// Проверка: глагол «смотрю на» конфликтует со «смотреть» — берём самую длинную форму

function personOf(subjectEn: string): 'first' | 'second' | 'third' {
  const s = subjectEn.toLowerCase()
  if (s === 'i') return 'first'
  if (s === 'he' || s === 'she' || s === 'it') return 'third'
  return 'second'
}

// 3-е лицо единственного числа: work → works, go → goes, carry → carries
function verb3(verb: string): string {
  if (verb === 'be') return 'is'
  if (verb === 'have') return 'has'
  if (verb === 'do') return 'does'
  if (verb === 'go') return 'goes'
  if (/(s|x|z|ch|sh|o)$/.test(verb)) return `${verb}es`
  if (/[^aeiou]y$/.test(verb)) return `${verb.slice(0, -1)}ies`
  return `${verb}s`
}

// V-ing: work → working, make → making, lie → lying, run → running
function verbIng(verb: string): string {
  if (verb.endsWith('ie')) return `${verb.slice(0, -2)}ying`
  if (verb.endsWith('e') && !verb.endsWith('ee')) return `${verb.slice(0, -1)}ing`
  // удвоение конечной согласной для коротких глаголов из списка
  if (DOUBLE_CONSONANT.has(verb) && /[^aeiouwxy][aeiou][^aeiouwxy]$/.test(verb)) {
    return `${verb}${verb.slice(-1)}ing`
  }
  return `${verb}ing`
}

// V2: неправильный из таблицы, иначе -ed (work → worked, carry → carried, stop → stopped)
function verb2(verb: string): string {
  const irr = IRREGULAR[verb]
  if (irr) return irr[0]
  return regularPast(verb)
}

// V3: неправильный из таблицы, иначе -ed
function verb3form(verb: string): string {
  const irr = IRREGULAR[verb]
  if (irr) return irr[1]
  return regularPast(verb)
}

function regularPast(verb: string): string {
  if (verb.endsWith('e')) return `${verb}d`
  if (/[^aeiou]y$/.test(verb)) return `${verb.slice(0, -1)}ied`
  if (DOUBLE_CONSONANT.has(verb) && /[^aeiouwxy][aeiou][^aeiouwxy]$/.test(verb)) {
    return `${verb}${verb.slice(-1)}ed`
  }
  return `${verb}ed`
}

// Перевод остатка предложения: фразы из словаря (длинные — первыми), неизвестное
// остаётся как есть (учитель увидит и поправит). Частица «не» и служебные
// будущие/прошлые связки (буду/был…) пропускаются — отрицание и формула времени
// уже зашиты в саму конструкцию (don't/will/was…), дубль в хвосте ломал ответ.
const SKIP_TOKENS = new Set([
  'не', 'нет', 'ни',
  'буду', 'будешь', 'будет', 'будем', 'будете', 'будут',
  'был', 'была', 'было', 'были', 'быть',
])

function translateRest(tokens: string[]): string {
  const out: string[] = []
  let i = 0
  const dict = [...WORDS].sort((a, b) => b[0].length - a[0].length)
  while (i < tokens.length) {
    if (SKIP_TOKENS.has(tokens[i])) {
      i += 1
      continue
    }
    let matched = false
    for (const [ru, en] of dict) {
      const parts = ru.split(' ')
      if (parts.length === 0) continue
      if (tokens.slice(i, i + parts.length).join(' ') === ru) {
        out.push(en)
        i += parts.length
        matched = true
        break
      }
    }
    if (!matched) {
      out.push(tokens[i])
      i += 1
    }
  }
  return out.join(' ')
}

export interface GuessResult {
  en: string
  ok: boolean // true — глагол узнаан, формула собрана; false — нужно вписать вручную
}

/**
 * Строит вариант английского перевода: русское предложение + время + тип.
 * Слагаемое: местоимение-подлежащее + глагол из словаря + хвост из словаря слов.
 */
export function guessEnglish(ruInput: string, tense: TenseKey | string, type: SentenceType): GuessResult {
  const ru = String(ruInput ?? '')
    .toLowerCase()
    .replace(/[.,!?;:«»"'()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!ru) return { en: '', ok: false }
  const tokens = ru.split(' ').filter(Boolean)

  // Подлежащее: местоимение в начале (или «это»)
  let subjectEn = ''
  let rest = tokens
  const PRONOUNS: Record<string, string> = { я: 'I', ты: 'you', он: 'he', она: 'she', оно: 'it', мы: 'we', вы: 'you', они: 'they', это: 'it' }
  if (tokens.length > 0 && PRONOUNS[tokens[0]]) {
    subjectEn = PRONOUNS[tokens[0]]
    rest = tokens.slice(1)
  }

  // Глагол: первая узнанная форма в остатке
  let verbEn = ''
  let restTokens: string[] = []
  for (let i = 0; i < rest.length; i++) {
    const v = RU_VERB_FORMS[rest[i]]
    if (v) {
      verbEn = v
      restTokens = [...rest.slice(0, i), ...rest.slice(i + 1)]
      break
    }
  }
  if (!verbEn) return { en: '', ok: false }

  const person = personOf(subjectEn)
  const third = person === 'third'
  const tail = translateRest(restTokens)

  // Сборка по формуле времени. tail добавляется в конце (утверждение/отрицание)
  const withTail = (body: string): string => (tail ? `${body} ${tail}` : body)
  const questionTail = (body: string): string => {
    // вопросительное слово (что/где/когда…) выносится вперёд
    const qWords = new Set(['what', 'where', 'when', 'why', 'who', 'how', 'how much'])
    const tailTokens = tail ? tail.split(' ') : []
    if (tailTokens.length > 0 && qWords.has(tailTokens[0])) {
      return `${tailTokens[0]} ${body} ${tailTokens.slice(1).join(' ')}`.trim()
    }
    return withTail(body)
  }

  let en = ''
  switch (tense) {
    case 'present_simple':
      if (type === 'affirmative') en = withTail(`${subjectEn} ${third ? verb3(verbEn) : verbEn}`)
      else if (type === 'negative') en = withTail(`${subjectEn} ${third ? "doesn't" : "don't"} ${verbEn}`)
      else en = questionTail(`${third ? 'Does' : 'Do'} ${subjectEn} ${verbEn}`)
      break
    case 'present_continuous': {
      const am = subjectEn === 'I' ? 'am' : third ? 'is' : 'are'
      if (type === 'affirmative') en = withTail(`${subjectEn} ${am} ${verbIng(verbEn)}`)
      else if (type === 'negative') {
        en =
          subjectEn === 'I'
            ? withTail(`I'm not ${verbIng(verbEn)}`)
            : withTail(`${subjectEn} ${third ? "isn't" : "aren't"} ${verbIng(verbEn)}`)
      } else en = questionTail(`${am.charAt(0).toUpperCase() + am.slice(1)} ${subjectEn} ${verbIng(verbEn)}`)
      break
    }
    case 'present_perfect': {
      const hv = third ? 'has' : 'have'
      const hvNeg = third ? "hasn't" : "haven't"
      const v3 = verb3form(verbEn)
      if (type === 'affirmative') en = withTail(`${subjectEn} ${hv} ${v3}`)
      else if (type === 'negative') en = withTail(`${subjectEn} ${hvNeg} ${v3}`)
      else en = questionTail(`${hv.charAt(0).toUpperCase() + hv.slice(1)} ${subjectEn} ${v3}`)
      break
    }
    case 'present_perfect_continuous': {
      const hv = third ? 'has' : 'have'
      const hvNeg = third ? "hasn't" : "haven't"
      if (type === 'affirmative') en = withTail(`${subjectEn} ${hv} been ${verbIng(verbEn)}`)
      else if (type === 'negative') en = withTail(`${subjectEn} ${hvNeg} been ${verbIng(verbEn)}`)
      else en = questionTail(`${hv.charAt(0).toUpperCase() + hv.slice(1)} ${subjectEn} been ${verbIng(verbEn)}`)
      break
    }
    case 'past_simple':
      if (type === 'affirmative') en = withTail(`${subjectEn} ${verb2(verbEn)}`)
      else if (type === 'negative') en = withTail(`${subjectEn} didn't ${verbEn}`)
      else en = questionTail(`Did ${subjectEn} ${verbEn}`)
      break
    case 'past_continuous': {
      const was = subjectEn === 'I' || third ? 'was' : 'were'
      const wasNeg = subjectEn === 'I' || third ? "wasn't" : "weren't"
      if (type === 'affirmative') en = withTail(`${subjectEn} ${was} ${verbIng(verbEn)}`)
      else if (type === 'negative') en = withTail(`${subjectEn} ${wasNeg} ${verbIng(verbEn)}`)
      else en = questionTail(`${was.charAt(0).toUpperCase() + was.slice(1)} ${subjectEn} ${verbIng(verbEn)}`)
      break
    }
    case 'past_perfect':
      if (type === 'affirmative') en = withTail(`${subjectEn} had ${verb3form(verbEn)}`)
      else if (type === 'negative') en = withTail(`${subjectEn} hadn't ${verb3form(verbEn)}`)
      else en = questionTail(`Had ${subjectEn} ${verb3form(verbEn)}`)
      break
    case 'past_perfect_continuous':
      if (type === 'affirmative') en = withTail(`${subjectEn} had been ${verbIng(verbEn)}`)
      else if (type === 'negative') en = withTail(`${subjectEn} hadn't been ${verbIng(verbEn)}`)
      else en = questionTail(`Had ${subjectEn} been ${verbIng(verbEn)}`)
      break
    case 'future_simple':
      if (type === 'affirmative') en = withTail(`${subjectEn} will ${verbEn}`)
      else if (type === 'negative') en = withTail(`${subjectEn} won't ${verbEn}`)
      else en = questionTail(`Will ${subjectEn} ${verbEn}`)
      break
    case 'future_continuous':
      if (type === 'affirmative') en = withTail(`${subjectEn} will be ${verbIng(verbEn)}`)
      else if (type === 'negative') en = withTail(`${subjectEn} won't be ${verbIng(verbEn)}`)
      else en = questionTail(`Will ${subjectEn} be ${verbIng(verbEn)}`)
      break
    case 'future_perfect':
      if (type === 'affirmative') en = withTail(`${subjectEn} will have ${verb3form(verbEn)}`)
      else if (type === 'negative') en = withTail(`${subjectEn} won't have ${verb3form(verbEn)}`)
      else en = questionTail(`Will ${subjectEn} have ${verb3form(verbEn)}`)
      break
    case 'future_perfect_continuous':
      if (type === 'affirmative') en = withTail(`${subjectEn} will have been ${verbIng(verbEn)}`)
      else if (type === 'negative') en = withTail(`${subjectEn} won't have been ${verbIng(verbEn)}`)
      else en = questionTail(`Will ${subjectEn} have been ${verbIng(verbEn)}`)
      break
    default:
      return { en: '', ok: false }
  }

  if (type === 'question' && !ru.includes('?')) en = `${en}?`
  return { en, ok: true }
}
