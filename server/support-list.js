// Только для оператора на сервере: npm run support. Никогда не открывать через HTTP.
// Показывает последние сообщения чата поддержки (пользователи и ответы команды)
import { db } from './db.js'
console.table(
  db
    .prepare(
      "select m.id, u.email, case m.from_staff when 1 then 'команда' else 'пользователь' end as who, m.body, m.created_at from support_messages m join users u on u.id = m.user_id order by m.id desc limit 50",
    )
    .all(),
)
