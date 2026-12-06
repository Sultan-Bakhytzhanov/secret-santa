import { seasonFor, daysToNewYear } from '../src/season-calendar.ts'
import assert from 'node:assert/strict'
const cases = {
  '01-10': 'winter',
  '01-11': 'frost',
  '02-07': 'valentine',
  '02-16': 'frost',
  '03-01': 'spring',
  '03-10': 'ribbon',
  '03-14': 'nauryz',
  '03-25': 'ribbon',
  '04-24': 'unity',
  '05-03': 'ribbon',
  '06-01': 'children',
  '06-29': 'summer',
  '07-06': 'summer',
  '12-16': 'winter',
  '07-08': 'summer',
  '09-01': 'knowledge',
  '10-20': 'republic',
  '10-27': 'halloween',
  '11-02': 'autumn',
  '12-01': 'winter',
}
for (const [d, s] of Object.entries(cases)) assert.equal(seasonFor(new Date('2027-' + d + 'T12:00:00+05:00')), s, d)
assert.equal(seasonFor(new Date('2026-11-30T19:00:00Z')), 'winter')
console.log('19 calendar checks passed')

const countdownCases = [
  ['2026-12-05T00:00:00+05:00', 27],
  ['2026-12-05T23:59:59+05:00', 27],
  ['2026-12-06T00:00:00+05:00', 26],
  ['2026-12-31T18:59:59Z', 1],
  ['2026-12-31T19:00:00Z', 0],
  ['2027-01-01T23:59:59+05:00', 0],
  ['2027-01-02T00:00:00+05:00', 364],
  ['2028-01-02T12:00:00+05:00', 365],
  ['2028-02-28T12:00:00+05:00', 308],
  ['2028-02-29T12:00:00+05:00', 307],
  ['2028-03-01T12:00:00+05:00', 306],
]
for (const [date, expected] of countdownCases) assert.equal(daysToNewYear(new Date(date)), expected, date)
console.log(`${countdownCases.length} New Year countdown checks passed`)

const { homeOccasion, holidaysFor } = await import('../src/season-calendar.ts')
const holidays = holidaysFor('KZ')
let checked = 0
for (const h of holidays) {
  const start = Date.UTC(2027, h.month - 1, h.day, 7)
  for (let offset = -5; offset <= h.duration; offset++) {
    const date = new Date(start + offset * 86400000)
    // Новый год считается весь декабрь: за 5 дней до праздника в декабре это ещё отсчёт до Нового года
    const december = new Date(date.getTime() + 5 * 3600000).getUTCMonth() === 11
    const expected =
      offset >= 0 && offset < h.duration
        ? { kind: 'greeting', holiday: h.id }
        : offset < 0 && -offset <= (h.countdown ?? 4)
          ? { kind: 'countdown', holiday: h.id, days: -offset }
          : december
            ? { kind: 'countdown', holiday: 'newYear', days: homeOccasion(date).days }
            : { kind: 'season', season: seasonFor(date) }
    assert.deepEqual(homeOccasion(date), expected, date.toISOString())
    checked++
  }
}
assert.deepEqual(homeOccasion(new Date('2026-12-31T18:59:59Z')), { kind: 'countdown', holiday: 'newYear', days: 1 })
assert.deepEqual(homeOccasion(new Date('2026-12-31T19:00:00Z')), { kind: 'greeting', holiday: 'newYear' })
assert.deepEqual(homeOccasion(new Date('2028-02-29T12:00:00+05:00')), { kind: 'season', season: 'frost' })
// День защиты хакатона: на главной отсчёт до Нового года
assert.deepEqual(homeOccasion(new Date('2026-12-06T12:00:00+05:00')), {
  kind: 'countdown',
  holiday: 'newYear',
  days: 26,
})
// Декабрь только про Новый год (решение Di): 13, 16 и 17 декабря отсчёт до Нового года
for (const [d, days] of [
  ['13', 19],
  ['16', 16],
  ['17', 15],
])
  assert.deepEqual(homeOccasion(new Date(`2026-12-${d}T12:00:00+05:00`)), {
    kind: 'countdown',
    holiday: 'newYear',
    days,
  })
// Дня столицы больше нет: 6 июля обычный летний сезон
assert.deepEqual(homeOccasion(new Date('2027-07-06T12:00:00+05:00')), { kind: 'season', season: 'summer' })
assert.deepEqual(homeOccasion(new Date('2026-11-30T12:00:00+05:00')).kind, 'season')
console.log(`${checked + 8} holiday message checks passed`)

const { calendarSnapshot, KZ_PLACE } = await import('../src/season-calendar.ts')
let synced = 0
for (const h of holidays) {
  for (let offset = -4; offset < h.duration; offset++) {
    const date = new Date(Date.UTC(2027, h.month - 1, h.day + offset, 7))
    assert.equal(calendarSnapshot(date, KZ_PLACE).season, h.season, date.toISOString())
    assert.equal(seasonFor(date), h.season, date.toISOString())
    synced++
  }
}
for (const [date, season] of [
  ['2027-06-03', 'summer'],
  ['2027-09-03', 'autumn'],
  ['2027-12-18', 'winter'],
])
  assert.equal(calendarSnapshot(new Date(date + 'T12:00:00+05:00'), KZ_PLACE).season, season)
console.log(`${synced * 2 + 3} synchronization checks passed`)

// Календарь по стране пользователя
{
  const { regionFromTimeZone, homeOccasion, seasonFor: sf } = await import('../src/season-calendar.ts')
  assert.equal(regionFromTimeZone('Asia/Almaty'), 'KZ')
  assert.equal(regionFromTimeZone('Asia/Qostanay'), 'KZ')
  assert.equal(regionFromTimeZone('Europe/Moscow'), 'RU')
  assert.equal(regionFromTimeZone('Asia/Tashkent'), 'UZ')
  assert.equal(regionFromTimeZone('Asia/Bishkek'), 'KG')
  assert.equal(regionFromTimeZone('Europe/Berlin'), 'INTL')
  const ru = { region: 'RU', timeZone: 'Europe/Moscow' }
  const uz = { region: 'UZ', timeZone: 'Asia/Tashkent' }
  const intl = { region: 'INTL', timeZone: 'Europe/Berlin' }
  // День Республики (25 октября) есть только в Казахстане
  assert.deepEqual(homeOccasion(new Date('2027-10-25T12:00:00+05:00')), { kind: 'greeting', holiday: 'republic' })
  assert.notDeepEqual(homeOccasion(new Date('2027-10-25T12:00:00+03:00'), ru), {
    kind: 'greeting',
    holiday: 'republic',
  })
  assert.equal(sf(new Date('2027-10-22T12:00:00+03:00'), ru), 'autumn')
  // Наурыз: в Узбекистане есть, в России нет
  assert.deepEqual(homeOccasion(new Date('2027-03-21T12:00:00+05:00'), uz), { kind: 'greeting', holiday: 'nauryz' })
  assert.equal(sf(new Date('2027-03-18T12:00:00+03:00'), ru), 'ribbon')
  // Независимость Узбекистана 1 сентября
  assert.deepEqual(homeOccasion(new Date('2027-09-01T12:00:00+05:00'), uz), {
    kind: 'greeting',
    holiday: 'independence',
  })
  // Новый год везде, отсчёт в декабре
  assert.deepEqual(homeOccasion(new Date('2026-12-06T12:00:00+01:00'), intl), {
    kind: 'countdown',
    holiday: 'newYear',
    days: 26,
  })
  console.log('10 region calendar checks passed')
}
