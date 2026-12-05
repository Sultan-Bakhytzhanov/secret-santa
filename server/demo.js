// Демо-данные: 4 человека и группа «Офис 2026» с кодом DEMO26. Пароль у всех 123456.
// Добавляет, ничего не стирая. Полная очистка с демо — npm run seed (server/seed.js)
import bcrypt from 'bcryptjs'
import { db } from './db.js'

export const demoExists = () => !!db.prepare("select 1 from users where email = 'timur@demo.kz'").get()

export function insertDemo() {
  if (demoExists() || db.prepare("select 1 from groups where code = 'DEMO26'").get()) return false
  db.transaction(() => {
    const hash = bcrypt.hashSync('123456', 10)
    const people = [
      [
        'Тимур',
        '+7 701 000 00 01',
        'timur@demo.kz',
        'Алматы, Сатпаева 22, кв. 8',
        'bell',
        ['books', 'coffee', 'sport'],
        ['sweets'],
        'Хочу хорошую книгу про историю',
      ],
      [
        'Айгерим',
        '+7 701 000 00 02',
        'aigerim@demo.kz',
        'Алматы, Абая 10, кв. 5',
        'snow',
        ['books', 'boardgames', 'clothes', 'coffee', 'events'],
        ['candles', 'mugs'],
        'Шарф, зелёный или серый. Размер одежды S',
      ],
      [
        'Марат',
        '+7 701 000 00 03',
        'marat@demo.kz',
        'Алматы, Розыбакиева 5',
        'star',
        ['boardgames', 'coffee', 'tech'],
        ['sweets', 'toys'],
        '',
      ],
      [
        'Дана',
        '+7 701 000 00 04',
        'dana@demo.kz',
        'Алматы, Достык 40',
        'mitten',
        ['art', 'plants', 'care'],
        ['alcohol'],
        'Набор акварели',
      ],
    ]
    const ids = people.map(
      ([name, phone, email, address, avatar, likes, dislikes, note]) =>
        db
          .prepare(
            `insert into users (name, phone, email, address, avatar, pass_hash, likes, dislikes, wish_note, quiz_done, email_verified)
      values (?,?,?,?,?,?,?,?,?,1,1)`,
          )
          .run(name, phone, email, address, avatar, hash, JSON.stringify(likes), JSON.stringify(dislikes), note)
          .lastInsertRowid,
    )
    const gid = db
      .prepare(
        `insert into groups (name, budget, exchange_date, code, organizer_id) values ('Офис 2026', 10000, '2026-12-27', 'DEMO26', ?)`,
      )
      .run(ids[0]).lastInsertRowid
    ids.forEach((id) => db.prepare('insert into memberships (group_id, user_id) values (?,?)').run(gid, id))
    console.log(
      'Демо готово: timur@demo.kz, aigerim@demo.kz, marat@demo.kz, dana@demo.kz, пароль 123456. Код группы DEMO26',
    )
  })()
  return true
}
