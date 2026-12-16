import { expect, test, type Page } from '@playwright/test'
import { FakeBackend, shopDay } from './fake-backend.ts'

let backend: FakeBackend

test.beforeEach(async ({ page }) => {
  backend = new FakeBackend()
  await backend.install(page)
})

async function login(page: Page, path = '/admin') {
  await page.goto(path)
  await page.getByLabel('Email').fill('owner@example.com')
  await page.getByLabel('Пароль').fill('test-password')
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page.getByText('Владелец')).toBeVisible()
}

test('неверный пароль — остаёмся на входе', async ({ page }) => {
  await page.goto('/admin')
  await page.getByLabel('Email').fill('owner@example.com')
  await page.getByLabel('Пароль').fill('wrong')
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page.getByRole('button', { name: 'Войти' })).toBeVisible()
  await expect(page.getByText('Владелец')).toHaveCount(0)
})

test('админ записывает клиента вручную — запись появляется в календаре', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: '+ Запись' }).click()

  const sheet = page.getByRole('dialog', { name: 'Новая запись' })
  await sheet.getByLabel('Время').fill('15:30')
  await sheet.getByLabel('Услуга').selectOption({ label: 'Мужская стрижка · 45 мин · 5 000 ₸' })
  await sheet.getByLabel('Телефон клиента').fill('7015554433')
  await sheet.getByLabel('Имя клиента').fill('Пётр')
  await sheet.getByRole('button', { name: /Записать/ }).click()

  await expect(sheet).toBeHidden()
  await expect(page.getByRole('button', { name: /15:30 Пётр, Мужская стрижка/ })).toBeVisible()
  const [call] = backend.rpcCalls('admin_create_booking')
  expect(call).toMatchObject({
    p_service_id: 'svc-haircut',
    p_name: 'Пётр',
    p_phone: '+77015554433',
  })
  expect(new Date(String(call.p_starts_at)).toISOString()).toBe(new Date(`${shopDay()}T15:30:00+05:00`).toISOString())
})

test('«Сегодня / Завтра»: напоминание в WhatsApp ставит отметку', async ({ page }) => {
  backend.addAppointment({
    starts_at: new Date(`${shopDay(1)}T12:00:00+05:00`).toISOString(),
    client: { name: 'Иван', phone: '+77011112233' },
  })
  await login(page, '/admin/today')
  await expect(page.getByRole('heading', { name: /Завтра/ })).toBeVisible()
  await expect(page.getByText('не напомнили: 1')).toBeVisible()

  const popup = page.waitForEvent('popup')
  await page.getByRole('link', { name: 'Напомнить' }).click()
  const wa = await popup
  expect(wa.url()).toContain('https://wa.me/77011112233?text=')
  expect(decodeURIComponent(wa.url())).toContain('Напоминаем о записи')

  await expect(page.getByText('всем напомнили ✓')).toBeVisible()
  const patch = backend.calls.find((c) => c.method === 'PATCH' && c.path === '/rest/v1/appointments')
  expect(patch?.body).toMatchObject({ reminder_sent_at: expect.any(String) })
})

test('страница «Помощь» открывается из меню', async ({ page }, info) => {
  await login(page)
  await page.getByRole('link', { name: 'Помощь' }).click()
  await expect(page.getByRole('heading', { name: 'Как пользоваться' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '5. Напомнить клиентам' })).toBeVisible()
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/help-${info.project.name}.png`, fullPage: true })
})
