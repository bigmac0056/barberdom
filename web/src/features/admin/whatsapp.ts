import { SHOP } from '../../shared/lib/shop'

/** Ссылка wa.me: открывает чат с клиентом и готовым текстом. Отправляет Адиль сам. */
export function whatsappLink(phoneE164: string, text: string): string {
  return `https://wa.me/${phoneE164.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
}

type MsgInput = { clientName: string; service: string; when: string; master: string }

export function confirmText({ clientName, service, when, master }: MsgInput) {
  return (
    `Здравствуйте, ${clientName}! Вы записаны в ${SHOP.name}: ${service}, ${when}, мастер ${master}. ` +
    `Адрес: Павлодар, ул. Уральская 42. Если планы изменятся — напишите нам, пожалуйста.`
  )
}

export function reminderText({ clientName, service, when, master }: MsgInput) {
  return (
    `Здравствуйте, ${clientName}! Напоминаем о записи в ${SHOP.name}: ${service}, ${when}, мастер ${master}. ` +
    `Ждём вас по адресу ул. Уральская 42. Если не получается прийти — напишите, перенесём.`
  )
}
