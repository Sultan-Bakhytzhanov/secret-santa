import { createContext, useContext, useEffect, useState } from 'react'
import { calendarSnapshot } from './season-calendar'
export const CalendarContext = createContext(calendarSnapshot())
export function useCalendar() {
  return useContext(CalendarContext)
}
export function useCalendarClock() {
  const [value, setValue] = useState(() => calendarSnapshot())
  useEffect(() => {
    const update = () => {
      const next = calendarSnapshot()
      setValue((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    }
    const timer = window.setInterval(update, 1000)
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    update()
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return value
}
