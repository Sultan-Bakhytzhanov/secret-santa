# Бэк по «Спецификации API» v4

Сервер отвечает по спецификации из плана, но старые адреса текущего фронта не сломаны.
Фронт переходит на новые ответы по одному экрану, когда удобно.

## Как фронту включить новые ответы

Добавить в `fetch` заголовок `X-Api-Version: 4`. Он нужен только там, где у старого и нового
ответа один адрес, но разная форма. Без заголовка эти адреса отвечают как раньше:

| Адрес | Без заголовка (текущий фронт) | С `X-Api-Version: 4` |
| --- | --- | --- |
| `GET /api/groups/:id` | `progress` числом, `purchased`, `exclusions` парами `{giver, receiver}` | `GroupFull`: `myStatus`, `progress` объектом (только организатору), `exclusions` наборами, `wishCount`, `recipient.items` |
| `GET /api/notifications` | массив `{id, groupId, body, seen, createdAt}` | `{ unread, items: Notification[] }` |
| `GET/POST /api/groups/:id/chats/recipient` и `santa` | `{id, body, name, mine, createdAt}`, тело `{body}` | `ChatPage`, тело `{text, kind}`, ответ 201 `Message` |
| `status` группы | `drawn` и после раскрытия | `revealed` после раскрытия |

Чат `group` (общий) работает только по спецификации, старый фронт пользуется `general`, это та же переписка.
Время в новых ответах в ISO с `Z`, в старых как раньше (`2026-12-05 11:20:00`).

## Что сделано

- Ошибки везде в формате `{ error, code, field?, details? }`, коды и HTTP-статусы как в таблице спецификации.
- `GET/POST/PATCH/DELETE /api/wishlist`, у позиции есть `comment`. Старое поле `wishItems` в `/api/me` читает ту же таблицу.
- В `User`: `dontGift`, `sizes`, `telegramLinked` (пока всегда `false`).
- Группа: `drawDate`, `rules`, `cover`, `budgetMin` с проверками; `PATCH /api/groups/:id`; `myRecipient` в `GET /api/groups`; уведомление `member_joined`.
- `PUT /exclusions` принимает `{ sets }` и сразу отвечает `feasible` и `problem`. Старый формат `{ exclusions }` тоже работает.
- `POST /draw`: 403, 409, 422 `draw_impossible` с `details: { userId, name }`; повторный вызов не создаёт вторую жеребьёвку.
- `POST /redraw` с `remove`, `POST /status` (`purchased`, `received`), `POST /remind`, `POST/GET /reveal`.
- `GET /api/chats` с `unread`, `?after=` в чате, стикеры, лимит 1 сообщение в секунду (429), уведомление `new_message` не чаще раза в 5 минут.
- Переписка пары хранится без отправителя: `(группа, даритель, направление, текст)`. Старые сообщения перенесены при первом запуске.
- Планировщик: автожеребьёвка в `drawDate` в 10:00 по Алматы, напоминания за 3 и за 1 день до вручения.
- `DATA_DIR` для базы на томе Railway, `HOST` для `0.0.0.0` на сервере.

## Чего ещё нет

- Telegram: привязка, рассылка, восстановление пароля (`/me/telegram`, `/password/*`).
- `GET /api/events` (P1), эльф, превью ссылок, `POST /me/avatar` (P2).
- Новая логика `DELETE /me` (обезличивание после жеребьёвки).
- Новые ключи аватарок принимаются, но старые (`tree`, `snow`…) тоже, пока ими пользуется текущий фронт.

## Добавлено сверх спецификации (предлагаю записать в журнал изменений как версию 5)

- Заголовок `X-Api-Version: 4` для адресов, где старый и новый ответ различаются.
- Виды уведомлений `draw_cancelled` (старая отмена жеребьёвки), `removed` (исключили из группы), `info` (прочее).
- В ответе `PUT /exclusions` ещё `ok: true`, в `POST /notifications/read` ещё `ok: true`.

## Проверка

`npm test` гоняет старые проверки и `tests/spec-v4.mjs`: настоящий сервер на временной базе и сценарий
регистрация → вишлист → группа → исключения → жеребьёвка → статусы → чаты → уведомления → перезапуск → раскрытие.
