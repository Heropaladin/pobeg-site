// Лого игры «Битва за булочки Галлины» — круглая эмблема с курицей-пекарем.
// Обычный <img> вместо next/image: не тянет sharp в standalone-сборку и одинаково
// работает в dev и проде. Файл лежит в public/logo.png.

export function GameLogo({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src="/logo.png"
      alt="Битва за булочки Галлины"
      width={size}
      height={size}
      className={`shrink-0 rounded-xl object-cover shadow-sm ${className}`}
    />
  )
}
