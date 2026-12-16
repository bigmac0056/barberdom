import { describe, expect, it } from 'vitest'
import { scrubEvent, scrubText } from './sentry'

describe('Sentry: личные данные не уходят', () => {
  it('телефоны в любом виде → [телефон]', () => {
    for (const p of ['+77011112233', '+7 701 111 22 33', '8 (701) 111-22-33', '%2B77011112233', '77011112233']) {
      expect(scrubText(`клиент ${p} записан`)).toBe('клиент [телефон] записан')
    }
  })

  it('токен ссылки /b/… и прочие UUID → [id]', () => {
    expect(scrubText('https://barberdom.barberdom-pvl.workers.dev/b/de874a3b-70f5-4af4-a582-e0aa9f88bc7d?new=1')).toBe(
      'https://barberdom.barberdom-pvl.workers.dev/b/[id]?new=1',
    )
  })

  it('время, цены и номера строк не трогаем', () => {
    const s = 'at index-BPhOuGC7.js:1:345730 · 2026-12-17T07:00:00Z · 5000 ₸ · 1797412105.123'
    expect(scrubText(s)).toBe(s)
  })

  it('событие целиком: сообщение, URL запроса, хлебные крошки', () => {
    const e = scrubEvent({
      message: 'fail for +77015554433',
      request: { url: 'https://x/rest/v1/clients?phone=eq.%2B77015554433' },
      breadcrumbs: [{ data: { url: '/b/00000000-0000-4000-8000-000000000001' } }],
    })
    expect(JSON.stringify(e)).not.toMatch(/7015554433|00000000-0000/)
  })
})
