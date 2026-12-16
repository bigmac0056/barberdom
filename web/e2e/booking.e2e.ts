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
