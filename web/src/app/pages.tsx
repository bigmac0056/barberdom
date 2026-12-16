import { Link } from 'react-router-dom'
import { useI18n } from '../shared/i18n/i18n'

export function NotFoundPage() {
  const { t } = useI18n()
  return (
    <div className="space-y-4 pt-10 text-center">
      <h1 className="font-display text-2xl">{t('notFound.title')}</h1>
      <Link to="/" className="inline-block rounded-full bg-gold px-6 py-3 font-semibold text-ink">
        {t('nav.home')}
      </Link>
    </div>
  )
}
