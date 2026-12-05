// Local operator only: never expose this command via HTTP.
import { db } from './db.js'
console.table(
  db
    .prepare(
      'select t.id,u.email,t.body,t.created_at from support_tickets t join users u on u.id=t.user_id order by t.id desc',
    )
    .all(),
)
