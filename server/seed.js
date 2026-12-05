// npm run seed: СТИРАЕТ все данные и создаёт демо заново. На рабочей базе не запускать
import { db } from './db.js'
import { insertDemo } from './demo.js'

db.exec(
  'delete from assignments; delete from memberships; delete from groups; delete from sessions; delete from users;',
)
insertDemo()
