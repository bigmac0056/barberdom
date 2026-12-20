import { expect, test } from '@playwright/test'
import { FakeBackend } from './fake-backend.ts'

let backend: FakeBackend

test.beforeEach(async ({ page }) => {
  backend = new FakeBackend()
  await backend.install(page)
})

test('клиент записывается: услуга → мастер → время → контакты → «Вы записаны!»', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Мужская стрижка/ }).click()
  await page.getByRole('button', { name: /Адиль/ }).click()

  await expect(page.getByRole('heading', { name: 'Выберите время' })).toBeVisible()
  await page.getByRole('button', { name: /Завтра/ }).click()
  await page.getByRole('button', { name: '14:00' }).click()

  await page.getByPlaceholder('Как к вам обращаться').fill('Иван')
  await page.getByPlaceholder('+7 (7__) ___-__-__').fill('7011112233')
  await page.getByRole('button', { name: 'Записаться' }).click()

  await expect(page.getByRole('heading', { name: 'Вы записаны!' })).toBeVisible()
  await expect(page.getByText('Мужская стрижка')).toBeVisible()
  await expect(page.getByText('Адиль')).toBeVisible()
  await expect(page.getByText('14:00–14:45')).toBeVisible()

  const [call] = backend.rpcCalls('create_booking')
  expect(call).toMatchObject({ p_name: 'Иван', p_phone: '+77011112233', p_employee_id: 'emp-adil' })
})

test('время заняли за секунду до нас → возврат к выбору времени с сообщением', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Мужская стрижка/ }).click()
  await page.getByRole('button', { name: /Любой мастер/ }).click()
  await page.getByRole('button', { name: /Завтра/ }).click()
  await page.getByRole('button', { name: '10:00' }).click()
  // кто-то занял 10:00, пока клиент вводил контакты
  const url = new URL(page.url())
  backend.takenByOthers.add(new Date(url.searchParams.get('t')!).toISOString())

  await page.getByPlaceholder('Как к вам обращаться').fill('Аня')
  await page.getByPlaceholder('+7 (7__) ___-__-__').fill('7019998877')
  await page.getByRole('button', { name: 'Записаться' }).click()

  await expect(page.getByRole('heading', { name: 'Выберите время' })).toBeVisible()
  await expect(page.getByText(/заняли|занято/i)).toBeVisible()
})

test('клиент отменяет запись по ссылке', async ({ page }) => {
  const a = backend.addAppointment({
    starts_at: new Date(Date.now() + 2 * 86400_000).toISOString(),
    client: { name: 'Иван', phone: '+77011112233' },
  })
  await page.goto(`/b/${a.cancel_token}`)
  await expect(page.getByText('Запись активна')).toBeVisible()

  await page.getByRole('button', { name: 'Отменить запись' }).click()
  await page.getByRole('button', { name: 'Да, отменить' }).click()

  await expect(page.getByText('Запись отменена')).toBeVisible()
  expect(backend.rpcCalls('cancel_booking')).toEqual([{ p_token: a.cancel_token }])
})

test('казахский язык переключается', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /ҚАЗ/i }).click()
  await expect(page.getByRole('button', { name: /Ерлер шаш қиюы/ })).toBeVisible()
})

test('Назад пропускает не показанный шаг выбора единственного мастера', async ({ page }) => {
  await page.route(/\/rest\/v1\/services(?:\?|$)/, (route) =>
    route.fulfill({ json: [{ id: 'solo-service', name_ru: 'Соло', name_kz: 'Соло', duration_min: 30, price: 3000, sort_order: 0 }] }),
  )
  await page.route(/\/rest\/v1\/employees(?:\?|$)/, (route) =>
    route.fulfill({ json: [{ id: 'solo-master', name: 'Мастер', photo_url: null, employee_services: [{ service_id: 'solo-service' }] }] }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: /Соло/ }).click()
  await expect(page.getByRole('heading', { name: 'Выберите время' })).toBeVisible()
  await page.getByRole('button', { name: 'Назад' }).click()
  await expect(page.getByRole('heading', { name: 'Выберите услугу' })).toBeVisible()
})

test('после потери ответа повтор отправляет тот же ключ, а запись подтверждается без localStorage', async ({ page }) => {
  const ids: string[] = []
  let committed: ReturnType<FakeBackend['addAppointment']> | undefined
  await page.addInitScript(() => {
    const getItem = Storage.prototype.getItem
    Storage.prototype.getItem = function get(key) {
      if (key === 'bd.lang') throw new DOMException('Storage unavailable', 'SecurityError')
      return getItem.call(this, key)
    }
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function set(key, value) {
      if (key === 'bd.lang' || key === 'bd.contact') throw new DOMException('Storage unavailable', 'SecurityError')
      return setItem.call(this, key, value)
    }
  })
  await page.route(/\/rest\/v1\/rpc\/create_booking$/, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    const body = route.request().postDataJSON()
    ids.push(body.p_request_id)
    if (!committed) {
      committed = backend.addAppointment({
        service_id: body.p_service_id,
        employee_id: body.p_employee_id,
        starts_at: body.p_starts_at,
        client: { name: body.p_name, phone: body.p_phone },
      })
      await route.abort()
      return
    }
    if (body.p_request_id !== ids[0]) {
      await route.fulfill({ status: 409, json: { message: 'Запрос не совпал' } })
      return
    }
    await route.fulfill({ json: {
      appointment_id: committed.id, cancel_token: committed.cancel_token, employee_id: committed.employee_id,
      starts_at: committed.starts_at, ends_at: committed.ends_at, price: committed.price,
    } })
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'ҚАЗ' }).click()
  await expect(page.getByRole('button', { name: /Ерлер шаш қиюы/ })).toBeVisible()
  await page.getByRole('button', { name: 'РУС' }).click()
  await page.getByRole('button', { name: /Мужская стрижка/ }).click()
  await page.getByRole('button', { name: /Адиль/ }).click()
  await page.getByRole('button', { name: /Завтра/ }).click()
  await page.getByRole('button', { name: '14:00' }).click()
  await page.getByPlaceholder('Как к вам обращаться').fill('Иван')
  await page.getByPlaceholder('+7 (7__) ___-__-__').fill('7011112233')
  await page.getByRole('button', { name: 'Записаться' }).click()
  await expect(page.getByText(/Не получилось записаться/)).toBeVisible()
  await page.getByRole('button', { name: 'Записаться' }).click()
  await expect(page.getByRole('heading', { name: 'Вы записаны!' })).toBeVisible()
  expect(ids).toHaveLength(2)
  expect(ids[0]).toMatch(/^[a-f0-9-]{36}$/)
  expect(ids[1]).toBe(ids[0])
  expect(backend.appointments).toHaveLength(1)
})
