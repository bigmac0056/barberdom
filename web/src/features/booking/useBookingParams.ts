import { useCallback } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'

/**
 * Состояние записи живёт в URL: ?s=<service>&m=<employee|any>&d=<YYYY-MM-DD>&t=<ISO>
 * Плюсы: системная кнопка «Назад» работает, ссылки из Instagram (?s=…&m=…) предзаполняют выбор.
 */
export type BookingParams = {
  serviceId: string | null
  master: string | null // 'any' | employee id
  day: string | null
  startsAt: string | null
}

export type Step = 'service' | 'master' | 'time' | 'contacts'
export const STEPS: Step[] = ['service', 'master', 'time', 'contacts']

export type FlowNotice = 'SLOT_TAKEN' | null

export function useBookingParams() {
  const [sp, setSp] = useSearchParams()
  const location = useLocation()

  const params: BookingParams = {
    serviceId: sp.get('s'),
    master: sp.get('m'),
    day: sp.get('d'),
    startsAt: sp.get('t'),
  }

  const step: Step = !params.serviceId ? 'service' : !params.master ? 'master' : !params.startsAt ? 'time' : 'contacts'

  const update = useCallback(
    (patch: Partial<Record<'s' | 'm' | 'd' | 't', string | null>>, opts?: { replace?: boolean; notice?: FlowNotice }) => {
      setSp(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === undefined) next.delete(k)
            else next.set(k, v)
          }
          return next
        },
        { replace: opts?.replace, state: opts?.notice ? { notice: opts.notice } : null },
      )
    },
    [setSp],
  )

  const back = useCallback((skipMaster: boolean) => {
    if (step === 'contacts') update({ t: null })
    else if (step === 'time' && !skipMaster) update({ m: null, d: null, t: null })
    else if (step === 'master' || step === 'time') update({ s: null, m: null, d: null, t: null })
  }, [step, update])

  const notice = ((location.state as { notice?: FlowNotice } | null)?.notice ?? null) as FlowNotice

  return { params, step, update, back, notice }
}
