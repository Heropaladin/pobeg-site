// ─── Готовый пул вопросов экзамена Pre-A1 (английский) ────────────────────────
// 4 секции × 40 вопросов = 160. На попытку из каждой секции берётся 9 → 36
// вопросов. Порог сдачи: общий 80% (29/36) И минимумы по секциям
// (аудирование 5/9, чтение/лексика/грамматика 6/9).
// Формат вопроса совпадает с UnitExamQuestion (см. src/lib/server/unit-exams.ts):
//   type: audio_text (аудирование) | mcq (варианты) | text (ввод ответа)
//   audio_script — текст синтеза речи для аудирования
//   accepted_answers — варианты верного ответа через «|» в эталоне

export interface PreA1PoolQuestion {
  id: string
  type: 'audio_text' | 'mcq' | 'text'
  prompt: string
  passage?: string
  audio_script?: string
  options?: string[]
  answer?: string
  accepted_answers?: string[]
}

export interface PreA1Pool {
  exam_level: string
  questions_per_section_draw: number
  total_draw: number
  pass_total_correct: number
  section_minimums: { listening: number; reading: number; vocab: number; grammar: number }
  sections: {
    listening: PreA1PoolQuestion[]
    reading: PreA1PoolQuestion[]
    vocab: PreA1PoolQuestion[]
    grammar: PreA1PoolQuestion[]
  }
}

const listening: PreA1PoolQuestion[] = [
  { id: 'pre_a1_lis_01', type: 'audio_text', audio_script: 'cat', prompt: 'Прослушай слово и напиши его по-английски.', accepted_answers: ['cat'] },
  { id: 'pre_a1_lis_02', type: 'audio_text', audio_script: 'dog', prompt: 'Прослушай слово и напиши его по-английски.', accepted_answers: ['dog'] },
  { id: 'pre_a1_lis_03', type: 'audio_text', audio_script: 'seven', prompt: 'Прослушай число и напиши его словами по-английски.', accepted_answers: ['seven', '7'] },
  { id: 'pre_a1_lis_04', type: 'audio_text', audio_script: 'twelve', prompt: 'Прослушай число и напиши его словами по-английски.', accepted_answers: ['twelve', '12'] },
  { id: 'pre_a1_lis_05', type: 'audio_text', audio_script: 'blue', prompt: 'Прослушай цвет и напиши его по-английски.', accepted_answers: ['blue'] },
  { id: 'pre_a1_lis_06', type: 'audio_text', audio_script: 'green', prompt: 'Прослушай цвет и напиши его по-английски.', accepted_answers: ['green'] },
  { id: 'pre_a1_lis_07', type: 'audio_text', audio_script: 'water', prompt: 'Прослушай слово и напиши его по-английски.', accepted_answers: ['water'] },
  { id: 'pre_a1_lis_08', type: 'audio_text', audio_script: 'book', prompt: 'Прослушай слово и напиши его по-английски.', accepted_answers: ['book'] },
  { id: 'pre_a1_lis_09', type: 'audio_text', audio_script: 'mother', prompt: 'Прослушай слово и напиши его по-английски.', accepted_answers: ['mother', 'mom'] },
  { id: 'pre_a1_lis_10', type: 'audio_text', audio_script: 'hello', prompt: 'Прослушай приветствие и напиши его.', accepted_answers: ['hello', 'hi'] },
  { id: 'pre_a1_lis_11', type: 'audio_text', audio_script: 'B-O-O-K', prompt: 'Послушай спеллинг по буквам и напиши слово.', accepted_answers: ['book'] },
  { id: 'pre_a1_lis_12', type: 'audio_text', audio_script: 'C-A-K-E', prompt: 'Послушай спеллинг по буквам и напиши слово.', accepted_answers: ['cake'] },
  { id: 'pre_a1_lis_13', type: 'audio_text', audio_script: 'T-E-A', prompt: 'Послушай спеллинг по буквам и напиши слово.', accepted_answers: ['tea'] },
  { id: 'pre_a1_lis_14', type: 'audio_text', audio_script: 'P-E-N', prompt: 'Послушай спеллинг по буквам и напиши слово.', accepted_answers: ['pen'] },
  { id: 'pre_a1_lis_15', type: 'audio_text', audio_script: 'M-I-L-K', prompt: 'Послушай спеллинг по буквам и напиши слово.', accepted_answers: ['milk'] },
  { id: 'pre_a1_lis_16', type: 'audio_text', audio_script: 'three', prompt: 'Напиши услышанное число словами.', accepted_answers: ['three', '3'] },
  { id: 'pre_a1_lis_17', type: 'audio_text', audio_script: 'fifteen', prompt: 'Напиши услышанное число словами.', accepted_answers: ['fifteen', '15'] },
  { id: 'pre_a1_lis_18', type: 'audio_text', audio_script: 'twenty', prompt: 'Напиши услышанное число словами.', accepted_answers: ['twenty', '20'] },
  { id: 'pre_a1_lis_19', type: 'audio_text', audio_script: 'red', prompt: 'Напиши услышанный цвет.', accepted_answers: ['red'] },
  { id: 'pre_a1_lis_20', type: 'audio_text', audio_script: 'black', prompt: 'Напиши услышанный цвет.', accepted_answers: ['black'] },
  { id: 'pre_a1_lis_21', type: 'audio_text', audio_script: 'My name is Tom.', prompt: 'Напиши имя из фразы.', accepted_answers: ['tom'] },
  { id: 'pre_a1_lis_22', type: 'audio_text', audio_script: 'I am nine.', prompt: 'Сколько лет говорящему? Напиши число цифрой или словом.', accepted_answers: ['9', 'nine'] },
  { id: 'pre_a1_lis_23', type: 'audio_text', audio_script: 'This is a bed.', prompt: 'Напиши предмет из фразы.', accepted_answers: ['bed'] },
  { id: 'pre_a1_lis_24', type: 'audio_text', audio_script: 'Open the door.', prompt: 'Напиши существительное из команды.', accepted_answers: ['door'] },
  { id: 'pre_a1_lis_25', type: 'audio_text', audio_script: 'Good morning.', prompt: 'Напиши фразу целиком.', accepted_answers: ['good morning'] },
  { id: 'pre_a1_lis_26', type: 'audio_text', audio_script: 'Good night.', prompt: 'Напиши фразу целиком.', accepted_answers: ['good night'] },
  { id: 'pre_a1_lis_27', type: 'audio_text', audio_script: 'Thank you.', prompt: 'Напиши фразу целиком.', accepted_answers: ['thank you', 'thanks'] },
  { id: 'pre_a1_lis_28', type: 'audio_text', audio_script: 'apple', prompt: 'Напиши услышанное слово.', accepted_answers: ['apple'] },
  { id: 'pre_a1_lis_29', type: 'audio_text', audio_script: 'bread', prompt: 'Напиши услышанное слово.', accepted_answers: ['bread'] },
  { id: 'pre_a1_lis_30', type: 'audio_text', audio_script: 'table', prompt: 'Напиши услышанное слово.', accepted_answers: ['table'] },
  { id: 'pre_a1_lis_31', type: 'audio_text', audio_script: 'chair', prompt: 'Напиши услышанное слово.', accepted_answers: ['chair'] },
  { id: 'pre_a1_lis_32', type: 'audio_text', audio_script: 'sister', prompt: 'Напиши услышанное слово.', accepted_answers: ['sister'] },
  { id: 'pre_a1_lis_33', type: 'audio_text', audio_script: 'friend', prompt: 'Напиши услышанное слово.', accepted_answers: ['friend'] },
  { id: 'pre_a1_lis_34', type: 'audio_text', audio_script: 'teacher', prompt: 'Напиши услышанное слово.', accepted_answers: ['teacher'] },
  { id: 'pre_a1_lis_35', type: 'audio_text', audio_script: 'window', prompt: 'Напиши услышанное слово.', accepted_answers: ['window'] },
  { id: 'pre_a1_lis_36', type: 'audio_text', audio_script: 'eight', prompt: 'Напиши услышанное число словами.', accepted_answers: ['eight', '8'] },
  { id: 'pre_a1_lis_37', type: 'audio_text', audio_script: 'eleven', prompt: 'Напиши услышанное число словами.', accepted_answers: ['eleven', '11'] },
  { id: 'pre_a1_lis_38', type: 'audio_text', audio_script: 'yellow', prompt: 'Напиши услышанный цвет.', accepted_answers: ['yellow'] },
  { id: 'pre_a1_lis_39', type: 'audio_text', audio_script: 'I have a dog.', prompt: 'Какое животное есть у говорящего?', accepted_answers: ['dog'] },
  { id: 'pre_a1_lis_40', type: 'audio_text', audio_script: 'Sit down, please.', prompt: 'Напиши первые два слова команды.', accepted_answers: ['sit down'] },
]

const reading: PreA1PoolQuestion[] = [
  { id: 'pre_a1_rea_01', type: 'mcq', prompt: "Вывеска: 'OPEN 08:00 - 20:00'. Когда открыто?", options: ['С 8 утра до 8 вечера', 'Только ночью', 'С 8 вечера до 8 утра', 'Закрыто'], answer: 'С 8 утра до 8 вечера' },
  { id: 'pre_a1_rea_02', type: 'mcq', prompt: "Текст: 'Hi! I am Anna. This is my cat, Milo.' Как зовут кота?", options: ['Milo', 'Anna', 'Tom', 'Max'], answer: 'Milo' },
  { id: 'pre_a1_rea_03', type: 'text', prompt: "Текст: 'My bag is red and small.' Какого цвета сумка? (по-русски)", accepted_answers: ['красный', 'красная', 'красного цвета'] },
  { id: 'pre_a1_rea_04', type: 'mcq', prompt: "Вывеска: 'NO PHONES'. Что означает?", options: ['Нельзя пользоваться телефонами', 'Бесплатный Wi-Fi', 'Ремонт телефонов', 'Телефонный магазин'], answer: 'Нельзя пользоваться телефонами' },
  { id: 'pre_a1_rea_05', type: 'mcq', prompt: "Текст: 'Tom is 10. Ben is 12.' Кто старше?", options: ['Ben', 'Tom', 'Они ровесники', 'В тексте не сказано'], answer: 'Ben' },
  { id: 'pre_a1_rea_06', type: 'text', prompt: "Текст: 'I have two apples and one tea.' Сколько яблок? (цифрой)", accepted_answers: ['2', 'два'] },
  { id: 'pre_a1_rea_07', type: 'mcq', prompt: "Диалог: A: 'Where is my pen?' B: 'On the desk.' Где ручка?", options: ['На столе', 'В сумке', 'На полу', 'В шкафу'], answer: 'На столе' },
  { id: 'pre_a1_rea_08', type: 'mcq', prompt: "Вывеска: 'EXIT'. Что это?", options: ['Выход', 'Вход', 'Лифт', 'Касса'], answer: 'Выход' },
  { id: 'pre_a1_rea_09', type: 'mcq', prompt: "Текст: 'This is my father. His name is David.' Кто такой David?", options: ['Отец', 'Брат', 'Учитель', 'Друг'], answer: 'Отец' },
  { id: 'pre_a1_rea_10', type: 'text', prompt: "Текст: 'Tea $2, water $1.' Сколько стоит вода? (цифрой)", accepted_answers: ['1', '$1', '1$'] },
  { id: 'pre_a1_rea_11', type: 'mcq', prompt: "Текст: 'The room is big. The bed is white.' Какая кровать?", options: ['Белая', 'Чёрная', 'Большая', 'Старая'], answer: 'Белая' },
  { id: 'pre_a1_rea_12', type: 'mcq', prompt: "Вывеска: 'PUSH'. Что нужно сделать с дверью?", options: ['Толкнуть от себя', 'Потянуть на себя', 'Постучать', 'Закрыть на ключ'], answer: 'Толкнуть от себя' },
  { id: 'pre_a1_rea_13', type: 'mcq', prompt: "Текст: 'I am a student. She is a teacher.' Кем работает она?", options: ['Учительницей', 'Студенткой', 'Врачом', 'Водителем'], answer: 'Учительницей' },
  { id: 'pre_a1_rea_14', type: 'text', prompt: "Текст: 'Room 5 is upstairs.' Какой номер комнаты? (цифрой)", accepted_answers: ['5', 'пять'] },
  { id: 'pre_a1_rea_15', type: 'mcq', prompt: "Диалог: A: 'Are you OK?' B: 'Yes, thank you.' Что отвечает B?", options: ['Что всё в порядке', 'Что он голоден', 'Прощается', 'Спрашивает время'], answer: 'Что всё в порядке' },
  { id: 'pre_a1_rea_16', type: 'mcq', prompt: "Вывеска: 'CLOSED'. Что это значит?", options: ['Закрыто', 'Открыто', 'Скидка', 'Свободно'], answer: 'Закрыто' },
  { id: 'pre_a1_rea_17', type: 'mcq', prompt: "Текст: 'My dog is black. My bird is blue.' Какого цвета птица?", options: ['Синего', 'Чёрного', 'Зелёного', 'Красного'], answer: 'Синего' },
  { id: 'pre_a1_rea_18', type: 'text', prompt: "Текст: 'Please open page 14.' Какую страницу открыть?", accepted_answers: ['14'] },
  { id: 'pre_a1_rea_19', type: 'mcq', prompt: "Текст: 'Hello, I am Sam. This is my sister, Kate.' Кто такая Kate?", options: ['Сестра', 'Мама', 'Подруга', 'Учительница'], answer: 'Сестра' },
  { id: 'pre_a1_rea_20', type: 'mcq', prompt: "Вывеска: 'PULL'. Что нужно сделать?", options: ['Потянуть на себя', 'Толкнуть', 'Подождать', 'Позвонить'], answer: 'Потянуть на себя' },
  { id: 'pre_a1_rea_21', type: 'mcq', prompt: "Текст: 'I have a book and a pen.' Что есть у автора?", options: ['Книга и ручка', 'Телефон и ключ', 'Чай и хлеб', 'Кот и собака'], answer: 'Книга и ручка' },
  { id: 'pre_a1_rea_22', type: 'text', prompt: "Текст: 'Bus 18 is here.' Какой номер автобуса?", accepted_answers: ['18'] },
  { id: 'pre_a1_rea_23', type: 'mcq', prompt: "Диалог: A: 'What is this?' B: 'It is a key.' Что это?", options: ['Ключ', 'Окно', 'Стол', 'Сумка'], answer: 'Ключ' },
  { id: 'pre_a1_rea_24', type: 'mcq', prompt: "Вывеска: 'ENTRANCE'. Что это?", options: ['Вход', 'Выход', 'Туалет', 'Парковка'], answer: 'Вход' },
  { id: 'pre_a1_rea_25', type: 'mcq', prompt: "Текст: 'Milk is white. Coffee is black.' Какое молоко?", options: ['Белое', 'Чёрное', 'Красное', 'Синее'], answer: 'Белое' },
  { id: 'pre_a1_rea_26', type: 'text', prompt: "Текст: 'There are 3 chairs.' Сколько стульев?", accepted_answers: ['3', 'три'] },
  { id: 'pre_a1_rea_27', type: 'mcq', prompt: "Текст: 'Good morning, class! Sit down.' Куда обращаются?", options: ['К классу', 'К врачу', 'К водителю', 'К официанту'], answer: 'К классу' },
  { id: 'pre_a1_rea_28', type: 'mcq', prompt: "Диалог: A: 'Who is he?' B: 'My friend.' Кто он?", options: ['Друг', 'Брат', 'Дедушка', 'Сосед'], answer: 'Друг' },
  { id: 'pre_a1_rea_29', type: 'mcq', prompt: "Вывеска: 'QUIET, PLEASE'. О чём просят?", options: ['Соблюдать тишину', 'Не курить', 'Не бегать', 'Мыть руки'], answer: 'Соблюдать тишину' },
  { id: 'pre_a1_rea_30', type: 'text', prompt: "Текст: 'Bread $3, cake $4.' Сколько стоит торт?", accepted_answers: ['4', '$4', '4$'] },
  { id: 'pre_a1_rea_31', type: 'mcq', prompt: "Текст: 'My phone is new. My car is old.' Что старое?", options: ['Машина', 'Телефон', 'Книга', 'Дом'], answer: 'Машина' },
  { id: 'pre_a1_rea_32', type: 'mcq', prompt: "Диалог: A: 'Is this your bag?' B: 'No, it is her bag.' Чья сумка?", options: ['Её', 'Моя', 'Твоя', 'Их'], answer: 'Её' },
  { id: 'pre_a1_rea_33', type: 'mcq', prompt: "Вывеска: 'WATER ONLY'. Что разрешено?", options: ['Только вода', 'Только чай', 'Любая еда', 'Кофе и молоко'], answer: 'Только вода' },
  { id: 'pre_a1_rea_34', type: 'text', prompt: "Текст: 'I am 8 years old.' Сколько лет автору?", accepted_answers: ['8', 'восемь'] },
  { id: 'pre_a1_rea_35', type: 'mcq', prompt: "Текст: 'Look at the board.' Куда нужно посмотреть?", options: ['На доску', 'В окно', 'На дверь', 'На пол'], answer: 'На доску' },
  { id: 'pre_a1_rea_36', type: 'mcq', prompt: "Диалог: A: 'Goodbye!' B: 'Bye!' Что происходит?", options: ['Прощаются', 'Знакомятся', 'Извиняются', 'Благодарят'], answer: 'Прощаются' },
  { id: 'pre_a1_rea_37', type: 'mcq', prompt: "Текст: 'The window is open.' Что с окном?", options: ['Оно открыто', 'Оно закрыто', 'Оно разбито', 'Оно грязное'], answer: 'Оно открыто' },
  { id: 'pre_a1_rea_38', type: 'text', prompt: "Текст: 'One boy and one girl.' Сколько всего детей?", accepted_answers: ['2', 'два'] },
  { id: 'pre_a1_rea_39', type: 'mcq', prompt: "Вывеска: 'HELP DESK'. Что это?", options: ['Справочная / помощь', 'Выход на посадку', 'Багаж', 'Кафе'], answer: 'Справочная / помощь' },
  { id: 'pre_a1_rea_40', type: 'mcq', prompt: "Текст: 'I like tea, not coffee.' Что любит автор?", options: ['Чай', 'Кофе', 'Сок', 'Молоко'], answer: 'Чай' },
]

const vocab: PreA1PoolQuestion[] = [
  { id: 'pre_a1_voc_01', type: 'mcq', prompt: "Переведи: 'apple'", options: ['яблоко', 'хлеб', 'молоко', 'вода'], answer: 'яблоко' },
  { id: 'pre_a1_voc_02', type: 'text', prompt: "Напиши по-английски: 'вода'", accepted_answers: ['water'] },
  { id: 'pre_a1_voc_03', type: 'mcq', prompt: "Переведи: 'brother'", options: ['брат', 'сестра', 'отец', 'друг'], answer: 'брат' },
  { id: 'pre_a1_voc_04', type: 'text', prompt: "Напиши по-английски: 'книга'", accepted_answers: ['book'] },
  { id: 'pre_a1_voc_05', type: 'mcq', prompt: "Переведи: 'window'", options: ['окно', 'дверь', 'стол', 'стул'], answer: 'окно' },
  { id: 'pre_a1_voc_06', type: 'text', prompt: "Напиши по-английски: 'красный'", accepted_answers: ['red'] },
  { id: 'pre_a1_voc_07', type: 'mcq', prompt: "Антоним к 'big':", options: ['small', 'good', 'new', 'red'], answer: 'small' },
  { id: 'pre_a1_voc_08', type: 'mcq', prompt: "Антоним к 'good':", options: ['bad', 'old', 'tall', 'white'], answer: 'bad' },
  { id: 'pre_a1_voc_09', type: 'mcq', prompt: "Антоним к 'new':", options: ['old', 'fast', 'open', 'blue'], answer: 'old' },
  { id: 'pre_a1_voc_10', type: 'text', prompt: "Напиши по-английски: 'спасибо'", accepted_answers: ['thank you', 'thanks'] },
  { id: 'pre_a1_voc_11', type: 'mcq', prompt: "Переведи: 'teacher'", options: ['учитель', 'ученик', 'врач', 'повар'], answer: 'учитель' },
  { id: 'pre_a1_voc_12', type: 'text', prompt: "Напиши по-английски: 'собака'", accepted_answers: ['dog'] },
  { id: 'pre_a1_voc_13', type: 'mcq', prompt: "Переведи: 'milk'", options: ['молоко', 'чай', 'хлеб', 'сыр'], answer: 'молоко' },
  { id: 'pre_a1_voc_14', type: 'text', prompt: "Напиши по-английски: 'стол'", accepted_answers: ['table'] },
  { id: 'pre_a1_voc_15', type: 'mcq', prompt: "Переведи: 'chair'", options: ['стул', 'кровать', 'дверь', 'сумка'], answer: 'стул' },
  { id: 'pre_a1_voc_16', type: 'text', prompt: "Напиши по-английски: 'чёрный'", accepted_answers: ['black'] },
  { id: 'pre_a1_voc_17', type: 'mcq', prompt: "Переведи: 'morning'", options: ['утро', 'вечер', 'ночь', 'день'], answer: 'утро' },
  { id: 'pre_a1_voc_18', type: 'text', prompt: "Напиши по-английски: 'друг'", accepted_answers: ['friend'] },
  { id: 'pre_a1_voc_19', type: 'mcq', prompt: "Переведи: 'open'", options: ['открывать', 'закрывать', 'читать', 'писать'], answer: 'открывать' },
  { id: 'pre_a1_voc_20', type: 'text', prompt: "Напиши по-английски: 'ручка'", accepted_answers: ['pen'] },
  { id: 'pre_a1_voc_21', type: 'mcq', prompt: "Переведи: 'bread'", options: ['хлеб', 'яблоко', 'вода', 'чай'], answer: 'хлеб' },
  { id: 'pre_a1_voc_22', type: 'text', prompt: "Напиши по-английски: 'белый'", accepted_answers: ['white'] },
  { id: 'pre_a1_voc_23', type: 'mcq', prompt: "Переведи: 'bed'", options: ['кровать', 'окно', 'доска', 'сумка'], answer: 'кровать' },
  { id: 'pre_a1_voc_24', type: 'text', prompt: "Напиши по-английски: 'мама'", accepted_answers: ['mother', 'mom'] },
  { id: 'pre_a1_voc_25', type: 'mcq', prompt: "Переведи: 'listen'", options: ['слушать', 'смотреть', 'идти', 'есть'], answer: 'слушать' },
  { id: 'pre_a1_voc_26', type: 'text', prompt: "Напиши по-английски: 'синий'", accepted_answers: ['blue'] },
  { id: 'pre_a1_voc_27', type: 'mcq', prompt: "Переведи: 'door'", options: ['дверь', 'окно', 'комната', 'ключ'], answer: 'дверь' },
  { id: 'pre_a1_voc_28', type: 'text', prompt: "Напиши по-английски: 'зелёный'", accepted_answers: ['green'] },
  { id: 'pre_a1_voc_29', type: 'mcq', prompt: "Переведи: 'key'", options: ['ключ', 'телефон', 'сумка', 'книга'], answer: 'ключ' },
  { id: 'pre_a1_voc_30', type: 'text', prompt: "Напиши по-английски: 'сестра'", accepted_answers: ['sister'] },
  { id: 'pre_a1_voc_31', type: 'mcq', prompt: "Переведи: 'night'", options: ['ночь', 'утро', 'день', 'неделя'], answer: 'ночь' },
  { id: 'pre_a1_voc_32', type: 'text', prompt: "Напиши по-английски: 'читать'", accepted_answers: ['read'] },
  { id: 'pre_a1_voc_33', type: 'mcq', prompt: "Переведи: 'write'", options: ['писать', 'слушать', 'открывать', 'сидеть'], answer: 'писать' },
  { id: 'pre_a1_voc_34', type: 'text', prompt: "Напиши по-английски: 'жёлтый'", accepted_answers: ['yellow'] },
  { id: 'pre_a1_voc_35', type: 'mcq', prompt: "Переведи: 'bag'", options: ['сумка', 'стол', 'стул', 'дверь'], answer: 'сумка' },
  { id: 'pre_a1_voc_36', type: 'text', prompt: "Напиши по-английски: 'отец'", accepted_answers: ['father', 'dad'] },
  { id: 'pre_a1_voc_37', type: 'mcq', prompt: "Переведи: 'close'", options: ['закрывать', 'открывать', 'приходить', 'брать'], answer: 'закрывать' },
  { id: 'pre_a1_voc_38', type: 'text', prompt: "Напиши по-английски: 'комната'", accepted_answers: ['room'] },
  { id: 'pre_a1_voc_39', type: 'mcq', prompt: "Переведи: 'tea'", options: ['чай', 'вода', 'молоко', 'хлеб'], answer: 'чай' },
  { id: 'pre_a1_voc_40', type: 'text', prompt: "Напиши по-английски: 'кот'", accepted_answers: ['cat'] },
]

const grammar: PreA1PoolQuestion[] = [
  { id: 'pre_a1_gra_01', type: 'mcq', prompt: 'I ___ a student.', options: ['am', 'is', 'are', 'be'], answer: 'am' },
  { id: 'pre_a1_gra_02', type: 'mcq', prompt: 'She ___ my sister.', options: ['is', 'am', 'are', 'be'], answer: 'is' },
  { id: 'pre_a1_gra_03', type: 'mcq', prompt: 'They ___ at home.', options: ['are', 'is', 'am', 'be'], answer: 'are' },
  { id: 'pre_a1_gra_04', type: 'text', prompt: "Вставь форму to be: 'We ___ friends.'", accepted_answers: ['are'] },
  { id: 'pre_a1_gra_05', type: 'text', prompt: "Вставь форму to be: 'It ___ a cat.'", accepted_answers: ['is'] },
  { id: 'pre_a1_gra_06', type: 'mcq', prompt: "Выбери артикль: '___ apple'", options: ['an', 'a', 'the (нет)', 'many'], answer: 'an' },
  { id: 'pre_a1_gra_07', type: 'mcq', prompt: "Выбери артикль: '___ book'", options: ['a', 'an', 'are', 'am'], answer: 'a' },
  { id: 'pre_a1_gra_08', type: 'text', prompt: "Напиши множественное число: 'one book, two ___'", accepted_answers: ['books'] },
  { id: 'pre_a1_gra_09', type: 'text', prompt: "Напиши множественное число: 'one cat, three ___'", accepted_answers: ['cats'] },
  { id: 'pre_a1_gra_10', type: 'mcq', prompt: '___ is my phone. (рядом, одно)', options: ['This', 'These', 'Those', 'They'], answer: 'This' },
  { id: 'pre_a1_gra_11', type: 'mcq', prompt: '___ is my car over there. (далеко, одно)', options: ['That', 'This', 'These', 'We'], answer: 'That' },
  { id: 'pre_a1_gra_12', type: 'text', prompt: "Вставь притяжательное местоимение: 'I am Tom. ___ name is Tom.'", accepted_answers: ['my'] },
  { id: 'pre_a1_gra_13', type: 'mcq', prompt: 'This is Anna. ___ dog is big.', options: ['Her', 'His', 'My', 'Your'], answer: 'Her' },
  { id: 'pre_a1_gra_14', type: 'mcq', prompt: 'This is Ben. ___ bag is black.', options: ['His', 'Her', 'Its', 'Our'], answer: 'His' },
  { id: 'pre_a1_gra_15', type: 'mcq', prompt: "Отрицание: 'I ___ a teacher.'", options: ['am not', "isn't", "aren't", 'no'], answer: 'am not' },
  { id: 'pre_a1_gra_16', type: 'mcq', prompt: "Отрицание: 'He ___ here.'", options: ["isn't", "aren't", 'am not', 'not'], answer: "isn't" },
  { id: 'pre_a1_gra_17', type: 'mcq', prompt: "Отрицание: 'They ___ ready.'", options: ["aren't", "isn't", 'am not', 'no'], answer: "aren't" },
  { id: 'pre_a1_gra_18', type: 'mcq', prompt: "Вопрос: '___ you OK?'", options: ['Are', 'Is', 'Am', 'Be'], answer: 'Are' },
  { id: 'pre_a1_gra_19', type: 'mcq', prompt: "Вопрос: '___ this your pen?'", options: ['Is', 'Are', 'Am', 'Do'], answer: 'Is' },
  { id: 'pre_a1_gra_20', type: 'text', prompt: "Вставь артикль: '___ orange'", accepted_answers: ['an'] },
  { id: 'pre_a1_gra_21', type: 'text', prompt: "Напиши множественное число: 'one dog, five ___'", accepted_answers: ['dogs'] },
  { id: 'pre_a1_gra_22', type: 'text', prompt: "Напиши множественное число: 'one bus, two ___'", accepted_answers: ['buses'] },
  { id: 'pre_a1_gra_23', type: 'mcq', prompt: "Вопросительное слово: '___ is your name?'", options: ['What', 'Who', 'Where', 'How'], answer: 'What' },
  { id: 'pre_a1_gra_24', type: 'mcq', prompt: "Вопросительное слово: '___ is he? — My dad.'", options: ['Who', 'What', 'Where', 'Why'], answer: 'Who' },
  { id: 'pre_a1_gra_25', type: 'mcq', prompt: "Вопросительное слово: '___ is my bag?'", options: ['Where', 'Who', 'What', 'When'], answer: 'Where' },
  { id: 'pre_a1_gra_26', type: 'text', prompt: "Вставь местоимение: 'You are Ben. ___ bag is blue.'", accepted_answers: ['your'] },
  { id: 'pre_a1_gra_27', type: 'mcq', prompt: "Команда: '___ down, please.'", options: ['Sit', 'Sits', 'Sitting', 'Sat'], answer: 'Sit' },
  { id: 'pre_a1_gra_28', type: 'mcq', prompt: "Команда: '___ your book.'", options: ['Open', 'Opens', 'Opening', 'Opened'], answer: 'Open' },
  { id: 'pre_a1_gra_29', type: 'mcq', prompt: "Краткий ответ: 'Are you Tom? — Yes, I ___.'", options: ['am', 'is', 'are', 'do'], answer: 'am' },
  { id: 'pre_a1_gra_30', type: 'mcq', prompt: "Краткий ответ: 'Is it a dog? — No, it ___.'", options: ["isn't", "aren't", 'am not', "don't"], answer: "isn't" },
  { id: 'pre_a1_gra_31', type: 'text', prompt: "Напиши притяжательную форму: '___ name is Max.' (о коте/предмете)", accepted_answers: ['its'] },
  { id: 'pre_a1_gra_32', type: 'mcq', prompt: "Множественное число: 'one child, two ___'", options: ['children', 'childs', 'childes', 'child'], answer: 'children' },
  { id: 'pre_a1_gra_33', type: 'mcq', prompt: "Множественное число: 'one man, two ___'", options: ['men', 'mans', 'mens', 'man'], answer: 'men' },
  { id: 'pre_a1_gra_34', type: 'mcq', prompt: "Выбери правильный вариант: '___ is a red car.'", options: ['This', 'These', 'Those', 'They'], answer: 'This' },
  { id: 'pre_a1_gra_35', type: 'text', prompt: "Вставь форму to be: 'I ___ not tired.'", accepted_answers: ['am'] },
  { id: 'pre_a1_gra_36', type: 'mcq', prompt: "Вопрос: '___ old are you?'", options: ['How', 'What', 'Who', 'Where'], answer: 'How' },
  { id: 'pre_a1_gra_37', type: 'mcq', prompt: "Выбери артикль: 'I have ___ umbrella.'", options: ['an', 'a', 'is', 'are'], answer: 'an' },
  { id: 'pre_a1_gra_38', type: 'text', prompt: "Вставь форму to be: '___ she your sister?'", accepted_answers: ['is'] },
  { id: 'pre_a1_gra_39', type: 'mcq', prompt: "Выбери правильный вариант: 'We ___ in room 2.'", options: ['are', 'is', 'am', 'be'], answer: 'are' },
  { id: 'pre_a1_gra_40', type: 'mcq', prompt: "Команда: '___ to the teacher.'", options: ['Listen', 'Listens', 'Listening', 'Listened'], answer: 'Listen' },
]

export const PRE_A1_EXAM_POOL: PreA1Pool = {
  exam_level: 'pre_a1',
  questions_per_section_draw: 9,
  total_draw: 36,
  pass_total_correct: 29,
  section_minimums: { listening: 5, reading: 6, vocab: 6, grammar: 6 },
  sections: { listening, reading, vocab, grammar },
}
