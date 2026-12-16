import type { ButtonHTMLAttributes, ReactNode } from 'react'

/** Большая карточка-кнопка выбора (услуга, мастер) */
export function ChoiceCard({
  children,
  selected,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      className={`flex min-h-16 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors active:bg-smoke ${
        selected ? 'border-gold bg-smoke' : 'border-line bg-coal hover:border-gold/60'
      } ${rest.className ?? ''}`}
    >
      {children}
    </button>
  )
}

/** Основная кнопка действия: прилипает к низу экрана, в зоне большого пальца */
export function StickyAction({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-4 mt-6 bg-gradient-to-t from-ink via-ink/95 to-transparent px-4 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
      {children}
    </div>
  )
}

export function PrimaryButton({ children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      className={`min-h-14 w-full rounded-2xl bg-gold px-6 text-lg font-semibold text-ink shadow-lg shadow-black/40 transition-colors hover:bg-gold-light active:bg-gold-light disabled:cursor-not-allowed disabled:opacity-40 ${rest.className ?? ''}`}
    >
      {children}
    </button>
  )
}

export function Avatar({ name, url, size = 'md' }: { name: string; url?: string | null; size?: 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'size-14 text-xl' : 'size-11 text-base'
  if (url) return <img src={url} alt="" className={`${cls} shrink-0 rounded-full object-cover`} />
  return (
    <span
      aria-hidden
      className={`${cls} flex shrink-0 items-center justify-center rounded-full border border-gold/50 bg-smoke font-display text-gold-light`}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}

export function Skeleton({ rows = 4, className = 'h-16' }: { rows?: number; className?: string }) {
  return (
    <div className="space-y-2" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`${className} animate-pulse rounded-2xl bg-smoke`} />
      ))}
    </div>
  )
}
