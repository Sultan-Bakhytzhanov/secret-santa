import { useLanguage } from '../language'
import { translate, locale } from '../language'
import { useState, useEffect } from 'react'
import { tr } from '../language'
import { Link, useNavigate } from 'react-router-dom'
import { api, token, type User } from '../api'
import { useUser } from '../App'
import { useInstall } from '../pwa'
import { Avatar, AVATAR_KEYS, Icon, ICONS, TabBar } from '../components/ui'

export default function Profile() {
  useLanguage()

  const { user, setUser } = useUser()
  const nav = useNavigate()
  const [edit, setEdit] = useState(false)
  const [f, setF] = useState({ name: user!.name, phone: user!.phone, address: user!.address })
  const [err, setErr] = useState('')
  const [photoBusy, setPhotoBusy] = useState(false)
  // Выбор аватарки скрыт, открывается кнопкой с карандашом у портрета
  const [pickAvatar, setPickAvatar] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  // Подтверждение номера через бота Telegram: ссылка t.me/<бот>?start=<код>, бот просит поделиться контактом.
  // Когда человек возвращается на вкладку, обновляем профиль
  const [tgLogin, setTgLogin] = useState(false)
  const [phoneNote, setPhoneNote] = useState('')
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => setTgLogin(!!h.auth?.telegram))
      .catch(() => {})
    const refresh = () => {
      if (document.visibilityState === 'visible')
        api<User>('/me')
          .then(setUser)
          .catch(() => {})
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Бот Telegram открываем обычной ссылкой по нажатию, без всплывающего окна: во встроенных браузерах
  // (Kaspi, Instagram) пустое окно и переход в нём ломались. Запасной путь: найти бота и отправить ему код
  const [tgLink, setTgLink] = useState<{ url: string; purpose: 'phone' | 'notify' } | null>(null)
  async function openBot(purpose: 'phone' | 'notify') {
    setPhoneNote('')
    try {
      const r = await api<{ url: string }>(
        purpose === 'phone' ? '/auth/telegram/link' : '/telegram/notify-link',
        'POST',
      )
      setTgLink({ url: r.url, purpose })
    } catch (e) {
      setPhoneNote((e as Error).message)
    }
  }
  // Вернулся из Telegram и всё подтвердилось: панель больше не нужна
  useEffect(() => {
    if ((tgLink?.purpose === 'phone' && user?.phoneVerified) || (tgLink?.purpose === 'notify' && user?.tgNotify))
      setTgLink(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.phoneVerified, user?.tgNotify])
  const confirmPhone = () => openBot('phone')
  const linkTelegramNotify = () => openBot('notify')
  const tgCode = tgLink?.url.split('start=')[1] ?? ''
  const tgBot = tgLink?.url.match(/t\.me\/([\w]+)/)?.[1] ?? ''
  const tgPanel = tgLink && (
    <div className="card stack tg-link-panel">
      <strong>
        {tgLink.purpose === 'phone'
          ? tr('Подтверждение номера', 'Нөмірді растау', 'Confirm your phone')
          : tr('Уведомления в Telegram', 'Telegram-дағы хабарламалар', 'Telegram notifications')}
      </strong>
      <span className="muted small">
        {tgLink.purpose === 'phone'
          ? tr(
              'Откройте бота, нажмите «Старт», затем «Поделиться номером» и вернитесь на эту страницу.',
              'Ботты ашып, «Бастау», содан кейін «Нөмірмен бөлісу» басыңыз да, осы бетке оралыңыз.',
              'Open the bot, press Start, then Share phone, and come back to this page.',
            )
          : tr(
              'Откройте бота, нажмите «Старт» и вернитесь на эту страницу.',
              'Ботты ашып, «Бастау» басыңыз да, осы бетке оралыңыз.',
              'Open the bot, press Start and come back to this page.',
            )}
      </span>
      <a className="btn pine block" href={tgLink.url} target="_blank" rel="noopener noreferrer">
        {tr('Открыть бота в Telegram', 'Ботты Telegram-да ашу', 'Open the bot in Telegram')}
      </a>
      <span className="muted small">
        {tr('Не открывается? Найдите в Telegram', 'Ашылмаса, Telegram-да табыңыз', 'Not opening? Find')} @{tgBot}{' '}
        {tr('и отправьте ему:', 'және жіберіңіз:', 'in Telegram and send:')}
      </span>
      <button
        type="button"
        className="tg-code"
        onClick={() => navigator.clipboard?.writeText('/start ' + tgCode).catch(() => {})}
        aria-label={tr('Скопировать команду', 'Команданы көшіру', 'Copy command')}
      >
        /start {tgCode}
      </button>
      <button type="button" className="link" onClick={() => setTgLink(null)}>
        {translate('Отмена')}
      </button>
    </div>
  )
  if (!user) return null

  const patch = async (body: Partial<User>) => {
    setErr('')
    try {
      setUser(await api<User>('/me', 'PATCH', body))
      return true
    } catch (e) {
      setErr((e as Error).message)
      return false
    }
  }
  async function photo(file?: File) {
    if (!file) return
    setPhotoBusy(true)
    setErr('')
    const url = URL.createObjectURL(file)
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)
        throw Error('Выберите JPG, PNG или WebP до 10 МБ')
      const im = new Image()
      im.src = url
      await im.decode()
      const c = document.createElement('canvas')
      c.width = c.height = 256
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#f4e5ce'
      ctx.fillRect(0, 0, 256, 256)
      const side = Math.min(im.width, im.height)
      ctx.drawImage(im, (im.width - side) / 2, (im.height - side) / 2, side, side, 0, 0, 256, 256)
      if (await patch({ avatar: c.toDataURL('image/jpeg', 0.82) })) setPickAvatar(false)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      URL.revokeObjectURL(url)
      setPhotoBusy(false)
    }
  }
  async function save() {
    if (await patch(f)) setEdit(false)
  }
  async function logout() {
    await api('/logout', 'POST').catch(() => {})
    // Диалоги с эльфом хранятся на устройстве: при выходе их не оставляем
    for (const k of Object.keys(localStorage)) if (k.startsWith('gifto-elf:')) localStorage.removeItem(k)
    token.set(null)
    setUser(null)
    nav('/auth')
  }
  async function del() {
    setErr('')
    try {
      await api('/me', 'DELETE')
      token.set(null)
      setUser(null)
      nav('/auth')
    } catch (e) {
      setErr((e as Error).message)
      setConfirmDel(false)
    }
  }

  const Row = ({ label, k, type = 'text' }: { label: string; k: 'name' | 'phone' | 'address'; type?: string }) =>
    edit ? (
      <label className="field" style={{ padding: '8px 20px' }}>
        {label}
        <input type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      </label>
    ) : (
      <div className="row" style={{ minHeight: 58 }}>
        <div className="grow">
          <span className="muted small">{label}</span>
          <span>{user[k] || '—'}</span>
        </div>
      </div>
    )

  return (
    <div className="screen">
      <main className="scroll profile-scroll">
        <div className="profile-heading">
          <h1 className="title">{translate('Профиль')}</h1>
        </div>
        <header className="pad profile-identity profile-identity-center">
          <div className="profile-avatar-wrap">
            <span className="profile-avatar-frame">
              <Avatar name={user.avatar} size={96} />
            </span>
            <button
              className="profile-avatar-edit"
              aria-label={translate('Изменить аватарку')}
              aria-expanded={pickAvatar}
              onClick={() => setPickAvatar((v) => !v)}
            >
              <Icon d={pickAvatar ? ICONS.close : ICONS.edit} size={16} />
            </button>
          </div>
          <div className="profile-identity-copy">
            <h2 className="profile-name">{user.name}</h2>
            <span className="profile-email">{user.email}</span>
          </div>
        </header>

        {pickAvatar && (
          <div className="profile-avatar-panel">
            <h2 className="profile-avatar-title">{translate('Аватарка')}</h2>
            <div className="profile-avatar-options" role="radiogroup" aria-label={translate('Аватарки')}>
              {AVATAR_KEYS.map((k) => (
                <button
                  key={k}
                  role="radio"
                  aria-checked={user.avatar === k}
                  aria-label={translate('Аватарка ') + k}
                  onClick={async () => {
                    if (await patch({ avatar: k })) setPickAvatar(false)
                  }}
                  className="profile-avatar-choice"
                >
                  <Avatar name={k} size={40} />
                </button>
              ))}
            </div>
            <label className="photo-upload profile-photo-upload">
              {photoBusy ? translate('Обработка…') : translate('Загрузить своё фото')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={photoBusy}
                onChange={(e) => {
                  void photo(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
          </div>
        )}

        <section className="card profile-data-card">
          <div className="profile-data-heading">
            <span className="muted small">{translate('ЛИЧНЫЕ ДАННЫЕ')}</span>
            <button
              className="link"
              onClick={() => {
                if (edit) {
                  setEdit(false)
                  setF({ name: user.name, phone: user.phone, address: user.address })
                } else setEdit(true)
              }}
            >
              {edit ? translate('Отмена') : translate('Изменить')}
            </button>
          </div>
          {Row({ label: translate('Имя'), k: 'name' })}
          {Row({ label: translate('Телефон'), k: 'phone', type: 'tel' })}
          {!edit && (user.phoneVerified || tgLogin || phoneNote) && (
            <div className="profile-phone-check">
              {user.phoneVerified ? (
                <span className="verified-mark">✓ {tr('Номер подтверждён', 'Нөмір расталды', 'Phone confirmed')}</span>
              ) : (
                tgLogin && (
                  <button className="link" onClick={confirmPhone}>
                    {tr(
                      'Подтвердить номер через Telegram',
                      'Нөмірді Telegram арқылы растау',
                      'Confirm phone via Telegram',
                    )}
                  </button>
                )
              )}
              {phoneNote && <span className="muted small">{phoneNote}</span>}
            </div>
          )}
          {Row({ label: translate('Адрес'), k: 'address' })}
          {edit && (
            <div className="pad">
              <button className="btn red block" onClick={save}>
                {translate('Сохранить')}
              </button>
            </div>
          )}
          <div className="row">
            <div className="grow">
              <span>{translate('Показывать адрес моему Санте')}</span>
              <span className="muted small">{translate('Если выключить, Санта увидит «адрес скрыт»')}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={user.showAddress}
              aria-label={translate('Показывать адрес Санте')}
              onClick={() => patch({ showAddress: !user.showAddress })}
            />
          </div>
          {(user.telegramLinked || tgLogin) && (
            <div className="row">
              <div className="grow">
                <span>{tr('Уведомления в Telegram', 'Telegram-дағы хабарламалар', 'Telegram notifications')}</span>
                <span className="muted small">
                  {user.telegramLinked
                    ? tr(
                        'Жеребьёвка, сообщения в чатах и ответы поддержки придут от бота, когда сайт закрыт',
                        'Жеребе, чат хабарлары және қолдау жауаптары сайт жабық кезде боттан келеді',
                        'Draws, chat messages and support replies come from the bot while the site is closed',
                      )
                    : tr(
                        'Подключите бота, чтобы не пропустить жеребьёвку и сообщения',
                        'Жеребе мен хабарламаларды өткізіп алмау үшін ботты қосыңыз',
                        'Connect the bot so you do not miss draws and messages',
                      )}
                </span>
              </div>
              <button
                className="switch"
                role="switch"
                aria-checked={!!user.tgNotify}
                aria-label={tr('Уведомления в Telegram', 'Telegram-дағы хабарламалар', 'Telegram notifications')}
                onClick={() => (user.telegramLinked ? patch({ tgNotify: !user.tgNotify }) : linkTelegramNotify())}
              />
            </div>
          )}
        </section>
        {tgPanel}
        <div className="profile-menu">
          <Link className="row wishlist-link profile-menu-row" to={user.quizDone ? '/wishlist' : '/quiz?from=profile'}>
            <span className="profile-action-icon">
              <Icon d={ICONS.gift} />
            </span>
            <div className="grow">
              <strong>{translate('Мой вишлист')}</strong>
              <span className="muted small">
                {user.quizDone
                  ? translate('Посмотреть и изменить желания')
                  : translate('Расскажи Санте о своих желаниях')}
              </span>
            </div>
            <span aria-hidden="true">›</span>
          </Link>
          <Link className="row wishlist-link profile-menu-row" to="/notifications">
            <span className="profile-action-icon">
              <Icon d={ICONS.bell} />
            </span>
            <span className="grow">{translate('Уведомления')}</span>›
          </Link>
          <Link className="row wishlist-link profile-menu-row" to="/settings">
            <span className="profile-action-icon">
              <Icon d={ICONS.settings} />
            </span>
            <span className="grow">{translate('Настройки')}</span>›
          </Link>
          <Link className="row wishlist-link profile-menu-row" to="/support">
            <span className="profile-action-icon">
              <Icon d={ICONS.headset} />
            </span>
            <span className="grow">{translate('Тех поддержка')}</span>›
          </Link>
          <InstallRow />
        </div>

        <div className="pad" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '16px 20px' }}>
          {err && <div className="error">{translate(err)}</div>}
          <button className="btn ghost block" onClick={logout}>
            {translate('Выйти')}
          </button>
          <button
            className="link"
            style={{ color: 'var(--red)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
            onClick={() => (confirmDel ? del() : setConfirmDel(true))}
          >
            <Icon d={ICONS.trash} size={16} w={2} />
            {confirmDel ? translate('Нажмите ещё раз, чтобы удалить навсегда') : translate('Удалить аккаунт')}
          </button>
        </div>
      </main>
      <TabBar />
    </div>
  )
}

// «Установить приложение»: на Android системное окно, на iPhone подсказка. В установленном приложении не видна
function InstallRow() {
  const { mode, install } = useInstall()
  const [hint, setHint] = useState(false)
  if (!mode) return null
  return (
    <>
      <button
        type="button"
        className="row wishlist-link profile-menu-row"
        onClick={() => (mode === 'prompt' ? void install() : setHint(!hint))}
        aria-expanded={mode === 'ios' ? hint : undefined}
      >
        <span className="profile-action-icon">
          <Icon d={ICONS.phone} />
        </span>
        <span className="grow">
          <strong>{tr('Установить приложение', 'Қосымшаны орнату', 'Install the app')}</strong>
          <span className="muted small">
            {tr('Gifto на главном экране телефона', 'Gifto телефонның басты экранында', 'Gifto on your home screen')}
          </span>
        </span>
      </button>
      {hint && (
        <div className="install-hint">
          {tr(
            'В Safari нажмите «Поделиться» (квадрат со стрелкой вверх), затем «На экран Домой» и «Добавить».',
            'Safari-де «Бөлісу» батырмасын басыңыз (жоғары көрсеткісі бар шаршы), содан кейін «Басты экранға» және «Қосу».',
            'In Safari tap Share (the square with an up arrow), then Add to Home Screen and Add.',
          )}
        </div>
      )}
    </>
  )
}
