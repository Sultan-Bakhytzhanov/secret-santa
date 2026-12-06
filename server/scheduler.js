// Планировщик: автожеребьёвка в день drawDate и напоминания за 3 и за 1 день до вручения.
// Всё в 10:00 по Алматы. Раз в минуту проверяем, что пора сделать; сделанное пишем в scheduler_log,
// поэтому перезапуск сервера ничего не повторяет. Запускается из app.listen.
import { db } from './db.js'
import { almatyNow, daysBetween, memberIds, notify, drawPairs, drawProblemText, applyDraw, notifyCard } from './lib.js'
import { sendExchangeSoon } from './spec.js'

const once = (key, fn) => {
  if (db.prepare('select 1 from scheduler_log where key = ?').get(key)) return
  db.transaction(() => {
    db.prepare('insert into scheduler_log (key) values (?)').run(key)
    fn()
  })()
}

export function tick(now = new Date()) {
  const { date: today, hour } = almatyNow(now)
  if (hour < 10) return

  // Автожеребьёвка: статус open, drawDate сегодня или раньше
  const due = db
    .prepare("select * from groups where status = 'open' and draw_date is not null and draw_date <= ?")
    .all(today)
  for (const g of due) {
    const ids = memberIds(g.id)
    if (ids.length < 3) {
      once(`autodraw-few:${g.id}:${g.draw_date}`, () =>
        notify(g.organizer_id, g.id, `Автожеребьёвка в «${g.name}» не прошла: нужно минимум 3 участника`, 'info'),
      )
      continue
    }
    const r = drawPairs(g.id, ids)
    if (r.problem) {
      once(`autodraw-fail:${g.id}:${g.draw_date}`, () =>
        notify(g.organizer_id, g.id, 'Автожеребьёвка не прошла. ' + drawProblemText(r.problem), 'info'),
      )
      continue
    }
    try {
      db.transaction(() => applyDraw(g.id, r.pairs))()
    } catch (e) {
      if (e.status !== 409) throw e // 409: организатор успел провести жеребьёвку сам
    }
  }

  // Напоминания о вручении за 3 и за 1 день
  const soon = db
    .prepare("select * from groups where status = 'drawn' and revealed_at is null and exchange_date is not null")
    .all()
  for (const g of soon) {
    const n = daysBetween(today, g.exchange_date)
    if (n === 3 || n === 1) once(`soon:${g.id}:${g.exchange_date}:${n}`, () => sendExchangeSoon(g))
  }

  // День вручения: получатели открыток узнают о них (каждый один раз, отметка notified в santa_cards)
  const cards = db
    .prepare(
      `select distinct g.*, c.receiver_id as card_receiver from santa_cards c join groups g on g.id = c.group_id
       where c.notified = 0 and g.status = 'drawn' and g.exchange_date is not null and g.exchange_date <= ?`,
    )
    .all(today)
  for (const g of cards) notifyCard(g, g.card_receiver)
}

export function startScheduler() {
  const run = () => {
    try {
      tick()
    } catch (e) {
      console.error('[scheduler]', e)
    }
  }
  run()
  setInterval(run, 60_000).unref()
}
