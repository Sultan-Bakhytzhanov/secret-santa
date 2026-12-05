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
// Calendar dates in Kazakhstan, not browser UTC and not a user preference.
export function seasonFor(now: Date = new Date()): Season {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const md =
    Number(parts.find((p) => p.type === 'month')!.value) * 100 + Number(parts.find((p) => p.type === 'day')!.value)
  if (md >= 1220 || md <= 110) return 'winter'
  if (md >= 1210 && md <= 1217) return 'independence'
  if (md >= 1201) return 'winter'
  if (md >= 527 && md <= 602) return 'children'
  if (md >= 826 && md <= 902) return 'knowledge'
  if (md >= 207 && md <= 215) return 'valentine'
  if (md >= 301 && md <= 309) return 'spring'
  if (md >= 314 && md <= 324) return 'nauryz'
  if (md >= 424 && md <= 502) return 'unity'
  if (md >= 629 && md <= 707) return 'capital'
  if (md >= 1020 && md <= 1026) return 'republic'
  if (md >= 1027 && md <= 1101) return 'halloween'
  if (md < 301) return 'frost'
  if (md < 601) return 'ribbon'
  if (md < 901) return 'summer'
  return 'autumn'
}

// Count calendar days in the same timezone as seasonal styling.
const newYearCalendar = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Almaty',
  calendar: 'gregory',
  numberingSystem: 'latn',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
})
export function daysToNewYear(now: Date = new Date()): number {
  const parts = newYearCalendar.formatToParts(now)
  const year = Number(parts.find((p) => p.type === 'year')!.value)
  const month = Number(parts.find((p) => p.type === 'month')!.value)
  const day = Number(parts.find((p) => p.type === 'day')!.value)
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
export type HomeOccasion =
  | { kind: 'season'; season: Season }
  | { kind: 'countdown'; holiday: HolidayId; days: number }
  | { kind: 'greeting'; holiday: HolidayId }
export function homeOccasion(now: Date = new Date()): HomeOccasion {
  const parts = newYearCalendar.formatToParts(now)
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value)
  const year = part('year')
  const today = Date.UTC(year, part('month') - 1, part('day'))
  // Сначала поздравление, если праздник сегодня; иначе отсчёт до ближайшего праздника в его окне
  let next: { kind: 'countdown'; holiday: HolidayId; days: number } | null = null
  for (const h of holidays) {
    const window = 'countdown' in h ? h.countdown : 4
    for (const y of [year, year + 1]) {
      const remaining = (Date.UTC(y, h.month - 1, h.day) - today) / 86400000
      if (remaining <= 0 && remaining > -h.duration) return { kind: 'greeting', holiday: h.id }
      if (remaining >= 1 && remaining <= window && (!next || remaining < next.days))
        next = { kind: 'countdown', holiday: h.id, days: remaining }
    }
  }
  return next ?? { kind: 'season', season: seasonFor(now) }
}

export function calendarSnapshot(now: Date = new Date()) {
  const occasion = homeOccasion(now)
  const season: Season =
    occasion.kind === 'season' ? occasion.season : holidays.find((h) => h.id === occasion.holiday)!.season
  return { season, occasion }
}
