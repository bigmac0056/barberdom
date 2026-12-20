import { useEffect } from 'react'
import { useI18n } from '../../shared/i18n/i18n'
import { formatInstant } from '../../shared/lib/datetime'
import { formatPrice } from '../../shared/lib/format'
import { supabase } from '../../shared/lib/supabase'
import { Notice } from '../../shared/ui/Layout'
import { Skeleton } from '../../shared/ui/kit'
import { useEmployees, useServices, type Employee, type Service } from './api'
import { mastersForService, quoteRange, serviceQuote } from './quote'
import { ContactStep, MasterStep, ServiceStep, TimeStep } from './steps'
import { STEPS, useBookingParams, type BookingParams } from './useBookingParams'

function Hero() {
  const { t } = useI18n()
  return (
    <section className="pt-2 pb-6 text-center">
      <img src="/logo.webp" alt="BarberDom" width={112} height={112} fetchPriority="high" className="mx-auto size-28 rounded-full shadow-lg shadow-black/50" />
      <h1 className="mt-4 font-display text-3xl text-cream">{t('booking.title')}</h1>
      <p className="mt-1 text-sm text-muted">{t('brand.tagline')}</p>
      <div className="gold-rule mx-auto mt-5 w-2/3" />
    </section>
  )
}

function Progress({ index, onBack }: { index: number; onBack: () => void }) {
  const { t } = useI18n()
  return (
    <div className="mb-4 flex items-center gap-3 pt-1">
      <button
        type="button"
        onClick={onBack}
        aria-label={t('nav.back')}
        className="flex size-11 shrink-0 items-center justify-center rounded-full border border-line text-xl text-cream hover:border-gold/60"
      >
        ←
      </button>
      <div className="flex-1">
        <p className="mb-1 text-xs text-muted">
          {t('booking.step')} {index + 1} {t('booking.of')} {STEPS.length}
        </p>
        <div className="flex gap-1">
          {STEPS.map((s, i) => (
            <span key={s} className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-gold' : 'bg-line'}`} />
          ))}
        </div>
      </div>
    </div>
  )
}

/** Что уже выбрано — видно на шагах «время» и «контакты» */
function Summary({
  params,
  service,
  employee,
  masters,
}: {
  params: BookingParams
  service: Service
  employee: Employee | null
  masters: Employee[]
}) {
  const { t, pick, lang } = useI18n()
  const quote = serviceQuote(service, employee ? [employee] : masters)
  if (!quote) return null
  const variesByMaster = !employee && (quote.minPrice !== quote.maxPrice || quote.minDuration !== quote.maxDuration)
  return (
    <div className="mb-5 rounded-2xl border border-line bg-coal/60 px-4 py-3 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium text-cream">{pick(service, 'name')}</span>
        <span className="shrink-0 font-display text-gold-light lining-nums">
          {quoteRange(quote.minPrice, quote.maxPrice, formatPrice)} {t('booking.currency')}
        </span>
      </div>
      <p className="mt-0.5 text-muted">
        {employee ? employee.name : t('master.any')} · {quoteRange(quote.minDuration, quote.maxDuration)}{' '}
        {t('booking.minutes')}
      </p>
      {variesByMaster && (
        <p className="mt-1 text-xs text-muted">{t('booking.quoteVaries')}</p>
      )}
      {params.startsAt && (
        <p className="mt-1 font-medium text-gold-light first-letter:uppercase">{formatInstant(params.startsAt, lang)}</p>
      )}
    </div>
  )
}

export function BookingPage() {
  const { t } = useI18n()
  const services = useServices()
  const employees = useEmployees()
  const { params, step, update, back, notice } = useBookingParams()

  const service = services.data?.find((s) => s.id === params.serviceId) ?? null
  const masters = mastersForService(employees.data ?? [], params.serviceId)
  const onlyMasterId = masters.length === 1 ? masters[0].id : null
  const employee = masters.find((e) => e.id === params.master) ?? null
  const employeeId = params.master === 'any' ? null : (employee?.id ?? null)

  // Если услугу делает только один мастер — шаг выбора мастера пропускаем
  useEffect(() => {
    if (step === 'master' && onlyMasterId) {
      update({ m: onlyMasterId, d: null, t: null }, { replace: true })
    }
  }, [step, onlyMasterId, update])

  // Шаг наверх при смене шага (на телефоне список мог быть прокручен)
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [step])

  if (supabase === null) return <Notice>{t('state.noBackend')}</Notice>
  if (services.isError || employees.isError) return <Notice tone="danger">{t('state.error')}</Notice>
  if (services.isLoading || employees.isLoading) {
    return (
      <>
        <Hero />
        <Skeleton rows={5} />
      </>
    )
  }

  // Ссылка с неизвестной услугой/мастером → начинаем с выбора услуги.
  const brokenLink = (params.serviceId && !service) || (params.master && params.master !== 'any' && !employee)
  const pickService = (id: string) => update({ s: id, m: null, d: null, t: null })
  if (brokenLink) {
    return (
      <>
        <Hero />
        <h2 className="mb-3 font-display text-xl text-gold-light">{t('step.service')}</h2>
        <ServiceStep services={services.data!} employees={employees.data!} onPick={pickService} />
      </>
    )
  }

  const index = STEPS.indexOf(step)

  return (
    <div>
      {step === 'service' ? <Hero /> : <Progress index={index} onBack={() => back(onlyMasterId !== null)} />}

      <h2 className="mb-3 font-display text-2xl text-gold-light">{t(`step.${step}`)}</h2>

      {(step === 'time' || step === 'contacts') && service && (
        <Summary params={params} service={service} employee={employee} masters={masters} />
      )}

      {step === 'service' && <ServiceStep services={services.data!} employees={employees.data!} onPick={pickService} />}
      {step !== 'service' && masters.length === 0 && <Notice>{t('master.unavailable')}</Notice>}
      {step === 'master' && masters.length > 0 && (
        <MasterStep employees={masters} onPick={(id) => update({ m: id, d: null, t: null })} />
      )}
      {step === 'time' && masters.length > 0 && (
        <TimeStep params={params} employeeId={employeeId} update={update} notice={notice} />
      )}
      {step === 'contacts' && masters.length > 0 && (
        <ContactStep params={params} employeeId={employeeId} update={update} />
      )}
    </div>
  )
}
