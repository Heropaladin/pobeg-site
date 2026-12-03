import { Suspense } from 'react'
import App from '@/components/duel/app'

export default function Home() {
  // Suspense нужен для useSearchParams внутри App (SSR совместим с клиентом)
  return (
    <Suspense>
      <App />
    </Suspense>
  )
}
