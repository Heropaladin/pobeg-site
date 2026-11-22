// Разовое превращение фото в memoji-аватар (эмодзи для магазина).
// Запуск: bun scripts/make-avatar-memoji.ts
import ZAI from 'z-ai-web-dev-sdk'
import fs from 'fs'

const SRC = './upload/pasted_image_1795261364217.png'
const OUT = './public/avatars/night-walker.png'

async function main() {
  const zai = await ZAI.create()
  const imageBuffer = fs.readFileSync(SRC)
  const dataUrl = `data:image/png;base64,${imageBuffer.toString('base64')}`

  const response = await zai.images.generations.edit({
    prompt:
      'Transform this photo into an Apple Memoji style 3D cartoon emoji avatar character. Keep the same recognizable features: young man with wide happy smile showing teeth, black baseball cap worn forward, black rectangular glasses, light stubble beard, dark red t-shirt, dark navy blue jacket worn open, black backpack strap over shoulder. Glossy 3D memoji character like Apple emoji style, big head slightly oversized, friendly cheerful expression, pure white background, upper body portrait, centered composition, soft studio lighting, high quality',
    images: [{ url: dataUrl }],
    size: '1024x1024',
  })

  const base64 = response.data?.[0]?.base64
  if (!base64) throw new Error('Пустой ответ API')
  fs.writeFileSync(OUT, Buffer.from(base64, 'base64'))
  console.log(`Аватар сохранён: ${OUT}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
