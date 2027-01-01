// Заливает тестовые слова словаря и проверяет pool-эндпоинт
process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/custom'
const { PrismaClient } = require('@prisma/client')
const db = new PrismaClient()

async function main() {
  await db.vocabulary.deleteMany({})
  const rows = [
    { word: 'apple', translation: 'яблоко', language: 'en' },
    { word: "Amy doesn't have a job.", translation: 'У Эми нет работы.', language: 'en' },
    { word: "Anna's grandfather died when he was 90 years old.", translation: 'Дедушка Анны умер, когда ему было 90 лет.', language: 'en' },
    { word: 'I am cold.', translation: 'Мне холодно.', language: 'en' },
    { word: 'libro', translation: 'книга', language: 'es' },
    { word: 'ほん', translation: 'книга', language: 'ja' },
    { word: 'nolang', translation: 'без языка', language: '' },
  ]
  for (const r of rows) await db.vocabulary.create({ data: r })
  console.log('seeded', rows.length)
}
main().finally(() => db.$disconnect())
