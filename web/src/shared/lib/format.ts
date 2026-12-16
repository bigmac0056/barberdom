/** 5000 → «5 000» */
export function formatPrice(value: number): string {
  return value.toLocaleString('ru-RU').replace(/ /g, ' ')
}
