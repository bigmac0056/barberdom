import { useState, type FormEvent } from 'react'
import { PrimaryButton } from '../../shared/ui/kit'
import { useAuth } from './auth'

export function LoginPage() {
  const { signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const err = await signIn(email, password)
    setBusy(false)
    if (err) setError(err.includes('Invalid login') ? 'Неверный email или пароль' : 'Не удалось войти. Попробуйте ещё раз.')
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4">
      <img src="/logo-sm.webp" alt="" width={64} height={64} className="mx-auto size-16 rounded-full" />
      <h1 className="mt-4 text-center font-display text-2xl text-cream">BarberDom · Админка</h1>
      <form onSubmit={submit} method="post" action="/admin" className="mt-8 space-y-4">
        <label className="block">
          <span className="mb-1 block text-sm text-muted">Email</span>
          <input
            type="email"
            name="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-14 w-full rounded-2xl border border-line bg-coal px-4 text-lg text-cream focus:border-gold focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm text-muted">Пароль</span>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-14 w-full rounded-2xl border border-line bg-coal px-4 text-lg text-cream focus:border-gold focus:outline-none"
          />
        </label>
        {error && <p className="text-sm text-danger">{error}</p>}
        <PrimaryButton type="submit" disabled={busy || !email || !password}>
          {busy ? 'Входим…' : 'Войти'}
        </PrimaryButton>
        <p className="text-center text-xs text-muted">
          Войти нужно один раз — телефон запомнит. Когда он предложит сохранить пароль, нажмите «Сохранить».
        </p>
      </form>
    </div>
  )
}
