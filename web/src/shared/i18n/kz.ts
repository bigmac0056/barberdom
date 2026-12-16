import type { DictKey } from './ru'

// Перевод нужно вычитать носителю казахского (Адиль) перед запуском.
export const kz: Record<DictKey, string> = {
  'brand.tagline': 'Ерлерге арналған барбершоп',
  'shop.city': 'Павлодар',
  'shop.address': 'Уральская к-сі, 42',
  'shop.hours': 'Күн сайын 09:00 – 01:00',
  'shop.noDaysOff': 'демалыссыз',
  'shop.payOnSite': 'Төлем орнында',

  'nav.back': 'Артқа',
  'nav.call': 'Қоңырау шалу',
  'nav.route': 'Бағыт',
  'nav.home': 'Басты бетке',

  'booking.title': 'Онлайн жазылу',
  'booking.step': 'Қадам',
  'booking.of': '/',
  'booking.minutes': 'мин',
  'booking.currency': '₸',

  'step.service': 'Қызметті таңдаңыз',
  'step.master': 'Шеберді таңдаңыз',
  'step.time': 'Уақытты таңдаңыз',
  'step.contacts': 'Байланыс деректеріңіз',

  'master.any': 'Кез келген шебер',
  'master.anyHint': 'Бос уақыт көбірек',
  'master.barber': 'Барбер',

  'time.today': 'Бүгін',
  'time.tomorrow': 'Ертең',
  'time.noSlots': 'Бұл күні бос уақыт жоқ. Басқа күнді таңдаңыз.',
  'time.noDays': 'Алдағы екі аптада бос уақыт жоқ. Бізге қоңырау шалыңыз.',
  'time.morning': 'Таңертең',
  'time.day': 'Күндіз',
  'time.evening': 'Кешке',
  'time.night': 'Түнде (00:00-ден кейін)',

  'contacts.name': 'Аты',
  'contacts.namePlaceholder': 'Сізге қалай жүгінейік',
  'contacts.phone': 'Телефон',
  'contacts.comment': 'Пікір (міндетті емес)',
  'contacts.submit': 'Жазылу',
  'contacts.submitting': 'Жазып жатырмыз…',
  'contacts.note': 'Әкімші растау үшін сізге WhatsApp арқылы жазуы мүмкін.',
  'contacts.summary': 'Сіздің жазылуыңыз',

  'error.SLOT_TAKEN': 'Бұл уақытты жаңа ғана біреу алып қойды. Басқасын таңдаңыз.',
  'error.LIMIT_REACHED': 'Бұл нөмірде 3 белсенді жазылу бар. Көбірек керек болса, қоңырау шалыңыз.',
  'error.INVALID_INPUT': 'Аты мен телефон нөмірін тексеріңіз.',
  'error.generic': 'Жазылу мүмкін болмады. Қайталап көріңіз немесе қоңырау шалыңыз.',

  'manage.title': 'Сіздің жазылуыңыз',
  'manage.success': 'Сіз жазылдыңыз!',
  'manage.successHint': 'Бұл бетті сақтап қойыңыз — сілтеме арқылы жазылуды көруге немесе бас тартуға болады.',
  'manage.service': 'Қызмет',
  'manage.master': 'Шебер',
  'manage.when': 'Қашан',
  'manage.price': 'Бағасы',
  'manage.address': 'Мекенжай',
  'manage.status.booked': 'Жазылу белсенді',
  'manage.status.cancelled': 'Жазылудан бас тартылды',
  'manage.status.completed': 'Келді',
  'manage.status.no_show': 'Келмеді',
  'manage.addToCalendar': 'Күнтізбеге қосу',
  'manage.cancel': 'Жазылудан бас тарту',
  'manage.cancelConfirm': 'Жазылудан шынымен бас тартасыз ба?',
  'manage.cancelYes': 'Иә, бас тарту',
  'manage.cancelNo': 'Жоқ',
  'manage.cancelTooLate': 'Онлайн бас тарту басталуына 1 сағат қалғанға дейін ғана мүмкін. Қоңырау шалыңыз.',
  'manage.notFound': 'Жазылу табылмады. Сілтемені тексеріңіз.',
  'manage.bookAgain': 'Тағы жазылу',


  'state.loading': 'Жүктелуде…',
  'state.error': 'Деректерді жүктеу мүмкін болмады. Бетті жаңартып көріңіз.',
  'state.noBackend': 'Дерекқор әлі қосылмаған (VITE_SUPABASE_URL жоқ).',
  'state.empty': 'Әзірге қызметтер жоқ.',

  'notFound.title': 'Бет табылмады',
}
