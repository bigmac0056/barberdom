import { useEffect } from 'react'
import { useI18n } from '../../shared/i18n/i18n'
import { formatInstant } from '../../shared/lib/datetime'
import { formatPrice } from '../../shared/lib/format'
import { supabase } from '../../shared/lib/supabase'
import { Notice } from '../../shared/ui/Layout'
import { Skeleton } from '../../shared/ui/kit'
import { useEmployees, useServices, type Employee, type Service } from './api'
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
}: {
  params: BookingParams
  service: Service
  employee: Employee | null
}) {
  const { t, pick, lang } = useI18n()
  return (
    <div className="mb-5 rounded-2xl border border-line bg-coal/60 px-4 py-3 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium text-cream">{pick(service, 'name')}</span>
        <span className="shrink-0 font-display text-gold-light lining-nums">
          {formatPrice(service.price)} {t('booking.currency')}
        </span>
      </div>
      <p className="mt-0.5 text-muted">
        {employee ? employee.name : t('master.any')} · {service.duration_min} {t('booking.minutes')}
      </p>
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
  const masters = (employees.data ?? []).filter((e) => params.serviceId && e.service_ids.includes(params.serviceId))
  const employee = masters.find((e) => e.id === params.master) ?? null
  const employeeId = params.master === 'any' ? null : (employee?.id ?? null)

  // Если услугу делает только один мастер — шаг выбора мастера пропускаем
  useEffect(() => {
    if (step === 'master' && employees.data && masters.length === 1) {
      update({ m: masters[0].id }, { replace: true })
    }
  }, [step, employees.data, masters, update])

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

  // Ссылка с неизвестной услугой/мастером → начинаем с выбора услуги
  const brokenLink = (params.serviceId && !service) || (step !== 'master' && params.master && params.master !== 'any' && !employee)
  if (brokenLink) {
    return (
      <>
        <Hero />
        <h2 className="mb-3 font-display text-xl text-gold-light">{t('step.service')}</h2>
        <ServiceStep services={services.data!} onPick={(id) => update({ s: id, m: null, d: null, t: null })} />
      </>
    )
  }

  const index = STEPS.indexOf(step)

  return (
    <div>
      {step === 'service' ? <Hero /> : <Progress index={index} onBack={back} />}

      <h2 className="mb-3 font-display text-2xl text-gold-light">{t(`step.${step}`)}</h2>

      {(step === 'time' || step === 'contacts') && service && (
        <Summary params={params} service={service} employee={employee} />
      )}

      {step === 'service' && <ServiceStep services={services.data!} onPick={(id) => update({ s: id })} />}
      {step === 'master' && <MasterStep employees={masters} onPick={(id) => update({ m: id })} />}
      {step === 'time' && <TimeStep params={params} employeeId={employeeId} update={update} notice={notice} />}
      {step === 'contacts' && <ContactStep params={params} employeeId={employeeId} update={update} />}
    </div>
  )
}
