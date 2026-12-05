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
// Calendar dates in Kazakhstan, not browser UTC and not a user preference.
export function seasonFor(now: Date = new Date()): Season {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const md =
    Number(parts.find((p) => p.type === 'month')!.value) * 100 + Number(parts.find((p) => p.type === 'day')!.value)
  if (md >= 1201 || md <= 110) return 'winter'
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
