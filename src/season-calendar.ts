export type Season =
  | 'winter'
  | 'ribbon'
  | 'evening'
  | 'spring'
  | 'halloween'
  | 'valentine'
  | 'nauryz'
  | 'summer'
  | 'autumn'
  | 'frost'
  | 'unity'
  | 'capital'
  | 'republic'
  | 'children'
  | 'knowledge'
  | 'independence'
// Календарь праздников по стране пользователя. Страну определяем по часовому поясу браузера,
// без запроса геолокации; неизвестный пояс получает международный набор, а даты считаются в его поясе.
// Без параметров всё считается по Казахстану (Asia/Almaty), как раньше
export type Region = 'KZ' | 'RU' | 'UZ' | 'KG' | 'INTL'
const RU_ZONES =
  /^(Europe\/(Moscow|Kaliningrad|Samara|Volgograd|Saratov|Ulyanovsk|Astrakhan|Kirov)|Asia\/(Yekaterinburg|Omsk|Novosibirsk|Barnaul|Tomsk|Novokuznetsk|Krasnoyarsk|Irkutsk|Chita|Yakutsk|Khandyga|Vladivostok|Ust-Nera|Magadan|Sakhalin|Srednekolymsk|Kamchatka|Anadyr))$/
export function regionFromTimeZone(tz: string | undefined): Region {
  if (!tz) return 'KZ'
  if (/^Asia\/(Almaty|Qostanay|Aqtobe|Aqtau|Atyrau|Oral|Qyzylorda)$/.test(tz)) return 'KZ'
  if (/^Asia\/(Tashkent|Samarkand)$/.test(tz)) return 'UZ'
  if (tz === 'Asia/Bishkek') return 'KG'
  if (RU_ZONES.test(tz)) return 'RU'
  return 'INTL'
}
export type CalendarPlace = { region: Region; timeZone: string }
export const KZ_PLACE: CalendarPlace = { region: 'KZ', timeZone: 'Asia/Almaty' }
export function userPlace(): CalendarPlace {
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (!timeZone) return KZ_PLACE
    return { region: regionFromTimeZone(timeZone), timeZone }
  } catch {
    return KZ_PLACE
  }
}

function dateParts(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now)
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value)
  return { year: part('year'), month: part('month'), day: part('day') }
}

export function seasonFor(now: Date = new Date(), place: CalendarPlace = KZ_PLACE): Season {
  const { month, day } = dateParts(now, place.timeZone)
  const md = month * 100 + day
  const has = (id: HolidayId) => holidaysFor(place.region).some((h) => h.id === id)
  const kz = place.region === 'KZ'
  if (md >= 1220 || md <= 110) return 'winter'
  if (md >= 1201) return 'winter'
  if (has('children') && md >= 527 && md <= 602) return 'children'
  if (has('knowledge') && md >= 826 && md <= 902) return 'knowledge'
  if (has('valentine') && md >= 207 && md <= 215) return 'valentine'
  if (has('women') && md >= 301 && md <= 309) return 'spring'
  if (has('nauryz') && md >= 314 && md <= 324) return 'nauryz'
  if (kz && md >= 424 && md <= 502) return 'unity'
  if (kz && md >= 1020 && md <= 1026) return 'republic'
  if (has('halloween') && md >= 1027 && md <= 1101) return 'halloween'
  if (md < 301) return 'frost'
  if (md < 601) return 'ribbon'
  if (md < 901) return 'summer'
  return 'autumn'
}

// Count calendar days in the same timezone as seasonal styling.
export function daysToNewYear(now: Date = new Date(), place: CalendarPlace = KZ_PLACE): number {
  const { year, month, day } = dateParts(now, place.timeZone)
  if (month === 1 && day === 1) return 0
  return (Date.UTC(year + 1, 0, 1) - Date.UTC(year, month - 1, day)) / 86400000
}

// Each holiday owns its visual season throughout the countdown and greeting.
// All dates repeat annually; Na uryz has a three-day greeting window.
export const holidays = [
  // Новый год считаем весь декабрь, как было на главной до v17. Остальные праздники за 4 дня
  { id: 'newYear', season: 'winter', month: 1, day: 1, duration: 1, countdown: 31 },
  { id: 'valentine', season: 'valentine', month: 2, day: 14, duration: 1 },
  { id: 'women', season: 'spring', month: 3, day: 8, duration: 1 },
  { id: 'nauryz', season: 'nauryz', month: 3, day: 21, duration: 3 },
  { id: 'unity', season: 'unity', month: 5, day: 1, duration: 1 },
  { id: 'capital', season: 'capital', month: 7, day: 6, duration: 1 },
  { id: 'republic', season: 'republic', month: 10, day: 25, duration: 1 },
  { id: 'halloween', season: 'halloween', month: 10, day: 31, duration: 1 },
  { id: 'children', season: 'children', month: 6, day: 1, duration: 1 },
  { id: 'knowledge', season: 'knowledge', month: 9, day: 1, duration: 1 },
  { id: 'independence', season: 'independence', month: 12, day: 16, duration: 1 },
] as const
export type HolidayId = (typeof holidays)[number]['id']
type Holiday = { id: HolidayId; season: Season; month: number; day: number; duration: number; countdown?: number }
const pick = (...ids: HolidayId[]) => holidays.filter((h) => ids.includes(h.id)) as readonly Holiday[]
// Какие праздники есть в стране. День независимости у Узбекистана 1 сентября, у Кыргызстана 31 августа
const REGION_HOLIDAYS: Record<Region, readonly Holiday[]> = {
  // Решение Di 2026-12-06: без Дня столицы, а декабрь целиком отдан Новому году (без Дня Независимости 16 декабря)
  KZ: pick('newYear', 'valentine', 'women', 'nauryz', 'unity', 'republic', 'halloween', 'children', 'knowledge'),
  RU: pick('newYear', 'valentine', 'women', 'children', 'knowledge', 'halloween'),
  UZ: [
    ...pick('newYear', 'valentine', 'women', 'nauryz', 'children', 'halloween'),
    { id: 'independence', season: 'independence', month: 9, day: 1, duration: 1 },
  ],
  KG: [
    ...pick('newYear', 'valentine', 'women', 'nauryz', 'children', 'knowledge', 'halloween'),
    { id: 'independence', season: 'independence', month: 8, day: 31, duration: 1 },
  ],
  INTL: pick('newYear', 'valentine', 'women', 'halloween'),
}
export const holidaysFor = (region: Region) => REGION_HOLIDAYS[region]
export type HomeOccasion =
  | { kind: 'season'; season: Season }
  | { kind: 'countdown'; holiday: HolidayId; days: number }
  | { kind: 'greeting'; holiday: HolidayId }
export function homeOccasion(now: Date = new Date(), place: CalendarPlace = KZ_PLACE): HomeOccasion {
  const { year, month, day } = dateParts(now, place.timeZone)
  const today = Date.UTC(year, month - 1, day)
  // Сначала поздравление, если праздник сегодня; иначе отсчёт до ближайшего праздника в его окне
  let next: { kind: 'countdown'; holiday: HolidayId; days: number } | null = null
  for (const h of holidaysFor(place.region)) {
    const window = h.countdown ?? 4
    for (const y of [year, year + 1]) {
      const remaining = (Date.UTC(y, h.month - 1, h.day) - today) / 86400000
      if (remaining <= 0 && remaining > -h.duration) return { kind: 'greeting', holiday: h.id }
      if (remaining >= 1 && remaining <= window && (!next || remaining < next.days))
        next = { kind: 'countdown', holiday: h.id, days: remaining }
    }
  }
  return next ?? { kind: 'season', season: seasonFor(now, place) }
}

export function calendarSnapshot(now: Date = new Date(), place: CalendarPlace = userPlace()) {
  const occasion = homeOccasion(now, place)
  const season: Season =
    occasion.kind === 'season' ? occasion.season : holidays.find((h) => h.id === occasion.holiday)!.season
  return { season, occasion, region: place.region }
}
