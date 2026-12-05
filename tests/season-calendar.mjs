import { seasonFor } from '../src/season-calendar.ts'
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
  '06-01': 'summer',
  '06-29': 'capital',
  '07-08': 'summer',
  '09-01': 'autumn',
  '10-20': 'republic',
  '10-27': 'halloween',
  '11-02': 'autumn',
  '12-01': 'winter',
}
for (const [d, s] of Object.entries(cases)) assert.equal(seasonFor(new Date('2027-' + d + 'T12:00:00+05:00')), s, d)
assert.equal(seasonFor(new Date('2026-11-30T19:00:00Z')), 'winter')
console.log('19 calendar checks passed')
