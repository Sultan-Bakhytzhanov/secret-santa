// Встроенная в Node база SQLite (Node 22.13+), ничего не нужно компилировать
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import fs from 'node:fs'

const dir = path.dirname(fileURLToPath(import.meta.url))
// На Railway база лежит на томе: DATA_DIR, иначе путь тома, который Railway задаёт сам. Локально — корень проекта
const dataDir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(dir, '..')
fs.mkdirSync(dataDir, { recursive: true })
export const db = new DatabaseSync(path.join(dataDir, 'santa.db'))
db.exec('pragma journal_mode = WAL; pragma foreign_keys = ON;')
// Как в better-sqlite3: db.transaction(fn)() выполняет fn целиком или откатывает
db.transaction =
  (fn) =>
  (...args) => {
    db.exec('begin')
    try {
      const r = fn(...args)
      db.exec('commit')
      return r
    } catch (e) {
      db.exec('rollback')
      throw e
    }
  }

db.exec(`
create table if not exists users (
  id            integer primary key,
  name          text not null,
  phone         text not null default '',
  email         text not null unique collate nocase,
  address       text not null default '',
  show_address  integer not null default 1,      -- показывать адрес своему Санте
  avatar        text not null default 'tree',
  pass_hash     text not null,
  likes         text not null default '[]',       -- JSON: коды категорий
  dislikes      text not null default '[]',
  wish_note     text not null default '',
  quiz_done     integer not null default 0,
  created_at    text not null default (datetime('now'))
);
create table if not exists sessions (
  token    text primary key,
  user_id  integer not null references users(id) on delete cascade
);
create table if not exists groups (
  id             integer primary key,
  name           text not null,
  budget         integer,
  exchange_date  text,
  code           text not null unique,
  organizer_id   integer not null references users(id) on delete cascade,
  status         text not null default 'open' check (status in ('open','drawn')),
  created_at     text not null default (datetime('now'))
);
create table if not exists memberships (
  group_id  integer not null references groups(id) on delete cascade,
  user_id   integer not null references users(id) on delete cascade,
  joined_at text not null default (datetime('now')),
  primary key (group_id, user_id)
);
create table if not exists assignments (
  group_id     integer not null references groups(id) on delete cascade,
  giver_id     integer not null references users(id) on delete cascade,
  receiver_id  integer not null references users(id) on delete cascade,
  primary key (group_id, giver_id),
  unique (group_id, receiver_id),
  check (giver_id <> receiver_id)
);
`)

// Additive migrations preserve existing rooms and assignments.
for (const [table, column, definition] of [
  ['groups', 'budget_min', 'integer'],
  ['groups', 'draw_version', 'integer not null default 0'],
  ['memberships', 'purchased', 'integer not null default 0'],
  ['users', 'wish_items', "text not null default '[]'"],
]) {
  if (
    !db
      .prepare(`pragma table_info(${table})`)
      .all()
      .some((r) => r.name === column)
  )
    db.exec(`alter table ${table} add column ${column} ${definition}`)
}
db.exec(`
create table if not exists messages (id integer primary key autoincrement, group_id integer not null references groups(id) on delete cascade, sender_id integer not null references users(id) on delete cascade, giver_id integer references users(id) on delete cascade, body text not null, created_at text not null default (datetime('now')));
create table if not exists notifications (id integer primary key autoincrement, user_id integer not null references users(id) on delete cascade, group_id integer references groups(id) on delete cascade, body text not null, seen integer not null default 0, created_at text not null default (datetime('now')));
create table if not exists removed_members (group_id integer references groups(id) on delete cascade, user_id integer references users(id) on delete cascade, primary key(group_id,user_id));
create table if not exists support_tickets (id integer primary key autoincrement, user_id integer not null references users(id) on delete cascade, body text not null, created_at text not null default (datetime('now')));
create table if not exists exclusions (group_id integer not null references groups(id) on delete cascade, giver_id integer not null references users(id) on delete cascade, receiver_id integer not null references users(id) on delete cascade, primary key(group_id,giver_id,receiver_id));
create index if not exists messages_group on messages(group_id,giver_id,id);
create index if not exists notifications_user on notifications(user_id,seen,id);
`)

// ---------- спецификация API v4: только добавления, старые данные не трогаем ----------
const hasColumn = (table, column) =>
  db
    .prepare(`pragma table_info(${table})`)
    .all()
    .some((r) => r.name === column)
for (const [table, column, definition] of [
  ['users', 'dont_gift', "text not null default ''"],
  ['users', 'sizes', "text not null default '{}'"],
  ['groups', 'draw_date', 'text'],
  ['groups', 'rules', "text not null default ''"],
  ['groups', 'cover', "text not null default 'tree'"],
  ['groups', 'revealed_at', 'text'],
  ['memberships', 'received', 'integer not null default 0'],
  ['memberships', 'reveal_consent', 'integer not null default 0'],
  ['memberships', 'group_reveal_consent', 'integer not null default 0'],
  ['notifications', 'kind', "text not null default 'info'"],
  ['notifications', 'link', "text not null default ''"],
]) {
  if (!hasColumn(table, column)) db.exec(`alter table ${table} add column ${column} ${definition}`)
}

// Переписка пары хранится без отправителя: (группа, даритель, направление, текст).
// Старая таблица из ночной доработки хранила sender_id у всех сообщений, переносим её один раз.
if (!hasColumn('messages', 'direction')) {
  db.transaction(() => {
    db.exec(`
create table messages_v4 (
  id         integer primary key autoincrement,
  group_id   integer not null references groups(id) on delete cascade,
  giver_id   integer references users(id) on delete cascade,   -- null: общий чат группы
  direction  text check (direction in ('to_receiver','to_santa')), -- только у переписки пары
  sender_id  integer references users(id) on delete set null,     -- только у общего чата
  kind       text not null default 'text' check (kind in ('text','sticker')),
  body       text not null,
  created_at text not null default (datetime('now'))
);
insert into messages_v4 (id, group_id, giver_id, direction, sender_id, kind, body, created_at)
  select id, group_id, giver_id,
    case when giver_id is null then null when sender_id = giver_id then 'to_receiver' else 'to_santa' end,
    case when giver_id is null then sender_id else null end,
    'text', body, created_at
  from messages;
drop table messages;
alter table messages_v4 rename to messages;
create index if not exists messages_group on messages(group_id, giver_id, id);
`)
  })()
}

db.exec(`
create table if not exists wish_items (
  id         integer primary key autoincrement,
  user_id    integer not null references users(id) on delete cascade,
  title      text not null,
  comment    text not null default '',
  url        text not null default '',
  price      integer,
  image      text,
  created_at text not null default (datetime('now'))
);
create index if not exists wish_items_user on wish_items(user_id, id);
-- наборы исключений «не дарят друг другу»; рабочие запреты лежат в exclusions (в обе стороны)
create table if not exists exclusion_sets (
  group_id integer not null references groups(id) on delete cascade,
  set_no   integer not null,
  user_id  integer not null references users(id) on delete cascade,
  primary key (group_id, set_no, user_id)
);
-- до какого сообщения человек дочитал чат: для unread в GET /api/chats
create table if not exists chat_reads (
  user_id  integer not null references users(id) on delete cascade,
  group_id integer not null references groups(id) on delete cascade,
  thread   text not null,
  last_id  integer not null default 0,
  primary key (user_id, group_id, thread)
);
-- реакции на сообщения. Кто поставил, наружу не отдаём: только эмодзи, счётчик и mine
create table if not exists message_reactions (
  message_id integer not null references messages(id) on delete cascade,
  user_id    integer not null references users(id) on delete cascade,
  emoji      text not null,
  created_at text not null default (datetime('now')),
  primary key (message_id, user_id, emoji)
);
-- что планировщик уже сделал, чтобы не повторять после перезапуска
create table if not exists scheduler_log (key text primary key, done_at text not null default (datetime('now')));
`)

// Позиции вишлиста из ночной доработки жили JSON-строкой в users.wish_items. Переносим их в таблицу один раз
for (const u of db.prepare("select id, wish_items from users where wish_items not in ('', '[]')").all()) {
  let items = []
  try {
    items = JSON.parse(u.wish_items)
  } catch {}
  db.transaction(() => {
    const ins = db.prepare('insert into wish_items (user_id, title, url) values (?,?,?)')
    for (const x of Array.isArray(items) ? items : [])
      if (typeof x?.title === 'string' && x.title.trim())
        ins.run(u.id, x.title.trim(), typeof x.url === 'string' ? x.url : '')
    db.prepare("update users set wish_items = '[]' where id = ?").run(u.id)
  })()
}

// ---------- чат поддержки: переписка пользователя с командой Gifto через Telegram-группу ----------
// support_messages: сообщения пользователя (from_staff = 0) и ответы команды (from_staff = 1).
// support_tg: какое сообщение в группе Telegram к какому пользователю относится, чтобы Reply нашёл адресата.
// kv: мелкие настройки сервера, например offset long polling у бота
db.exec(`
create table if not exists support_messages (id integer primary key autoincrement, user_id integer not null references users(id) on delete cascade, body text not null, from_staff integer not null default 0, staff_name text not null default '', created_at text not null default (datetime('now')));
create index if not exists support_messages_user on support_messages(user_id,id);
create table if not exists support_tg (chat_id text not null, message_id integer not null, user_id integer not null references users(id) on delete cascade, primary key(chat_id,message_id));
create table if not exists kv (key text primary key, value text not null);
`)
// Старые обращения (одна таблица support_tickets) переносим в переписку один раз
if (!db.prepare("select 1 from kv where key = 'support_migrated'").get())
  db.transaction(() => {
    db.exec(
      'insert into support_messages (user_id, body, created_at) select user_id, body, created_at from support_tickets order by id',
    )
    db.prepare("insert into kv (key, value) values ('support_migrated', '1')").run()
  })()

// Imported corporate roster: invitations, not accounts or assignments.
db.exec(`create table if not exists corporate_invites (
  id integer primary key autoincrement,
  group_id integer not null references groups(id) on delete cascade,
  name text not null,
  email text not null collate nocase,
  unique(group_id,email)
);`)
for (const [column, definition] of [
  ['corporate', 'integer not null default 0'],
  ['capacity', 'integer not null default 50'],
]) {
  if (
    !db
      .prepare('pragma table_info(groups)')
      .all()
      .some((r) => r.name === column)
  )
    db.exec(`alter table groups add column ${column} ${definition}`)
}
// Лимит обычной группы стал 50 (решение Di 2026-12-06): старые обычные группы с лимитом 49 подтягиваем
db.exec('update groups set capacity = 50 where corporate = 0 and capacity = 49')
db.exec(`create table if not exists business_plans(user_id integer primary key references users(id) on delete cascade, expires integer not null);
create table if not exists collections(id integer primary key, owner integer not null references users(id) on delete cascade,name text not null,purpose text not null,target integer not null,event_date text not null,closed integer not null default 0,code text not null unique);
create table if not exists contributions(collection_id integer references collections(id) on delete cascade,user_id integer references users(id) on delete cascade,amount integer not null,state text not null default 'none',primary key(collection_id,user_id));
create table if not exists moments(id integer primary key,group_id integer references groups(id) on delete cascade,user_id integer references users(id) on delete cascade,body text not null,photo text not null default '',created_at text not null default(datetime('now')));
create table if not exists moment_comments(id integer primary key,post_id integer references moments(id) on delete cascade,user_id integer references users(id) on delete cascade,body text not null);
create table if not exists moment_reactions(post_id integer references moments(id) on delete cascade,user_id integer references users(id) on delete cascade,kind integer not null,primary key(post_id,user_id,kind));`)

// Открытка от Тайного Санты: пишется после жеребьёвки, получатель видит её в день вручения.
// receiver_id хранится, чтобы после перезапуска жеребьёвки старая открытка не ушла новому получателю
db.exec(`create table if not exists santa_cards (
  group_id integer not null references groups(id) on delete cascade,
  giver_id integer not null references users(id) on delete cascade,
  receiver_id integer not null references users(id) on delete cascade,
  body text not null,
  design text not null default 'snow',
  updated_at text not null default (datetime('now')),
  notified integer not null default 0,
  primary key (group_id, giver_id)
)`)

// ---------- подтверждение почты и телефона, вход через Google и Telegram (server/identity.js) ----------
for (const [column, definition] of [
  ['email_verified', 'integer not null default 0'],
  ['phone_verified', 'integer not null default 0'],
  ['google_sub', 'text'],
  ['telegram_id', 'text'],
  // Уведомления в Telegram (server/tg-notify.js): включены по умолчанию, работают, когда есть telegram_id
  ['tg_notify', 'integer not null default 1'],
]) {
  if (!hasColumn('users', column)) db.exec(`alter table users add column ${column} ${definition}`)
}
db.exec(`
create unique index if not exists users_google on users(google_sub) where google_sub is not null;
create unique index if not exists users_telegram on users(telegram_id) where telegram_id is not null;
create table if not exists email_codes (email text primary key collate nocase, code_hash text not null, payload text not null, attempts integer not null default 0, expires_at integer not null, sent_at integer not null);
`)
// Демо-аккаунты считаем подтверждёнными
db.exec("update users set email_verified = 1 where email like '%@demo.kz' and email_verified = 0")
