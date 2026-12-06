import { useLanguage } from '../language'
import { translate, locale, language } from '../language'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, token, type AuthOptions, type User } from '../api'
import { takeAfterLogin, useUser } from '../App'
import { Avatar, Icon, ICONS } from '../components/ui'
import { GiftoLogo } from '../components/GiftoIntro'

// Демо-аккаунты из npm run seed, пароль у всех 123456
const demo = () => [
  { name: 'Тимур', note: translate('организатор'), email: 'timur@demo.kz', avatar: 'bell' },
  { name: 'Айгерим', note: '', email: 'aigerim@demo.kz', avatar: 'snow' },
  { name: 'Марат', note: '', email: 'marat@demo.kz', avatar: 'star' },
  { name: 'Дана', note: '', email: 'dana@demo.kz', avatar: 'mitten' },
]

export default function Auth() {
  useLanguage()

  const [mode, setMode] = useState<'choice' | 'login' | 'register' | 'code'>('choice')
  // Регистрация с кодом из письма: почта, на которую ушёл код
  const [pendingEmail, setPendingEmail] = useState('')
  const [code, setCode] = useState('')
  const [providers, setProviders] = useState<AuthOptions>({ google: false, telegram: false, emailCode: false })
  const [showPassword, setShowPassword] = useState(false)
  const [f, setF] = useState({ name: '', phone: '', email: '', address: '', password: '' })
  const [confirmPassword, setConfirmPassword] = useState('')
  // Демо-вход: в разработке всегда, на сервере — пока там включён SEED_DEMO=1 (до защиты)
  const [demoOn, setDemoOn] = useState(import.meta.env.DEV)
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => {
        if (!import.meta.env.DEV) setDemoOn(h.demo === true)
        if (h.auth) setProviders(h.auth)
      })
      .catch(() => {})
  }, [])
  // Возврат после входа через Google или Telegram: /auth#login=<одноразовый код> или #authError=<текст>
  useEffect(() => {
    const h = new URLSearchParams(window.location.hash.slice(1))
    if (!h.has('login') && !h.has('authError')) return
    window.history.replaceState(null, '', window.location.pathname)
    if (h.get('authError')) setErr(h.get('authError')!)
    else void enter('/auth/exchange', { code: h.get('login') })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const mismatch = mode === 'register' && confirmPassword !== f.password
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const { setUser } = useUser()
  const nav = useNavigate()
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })

  async function enter(path: string, body: object) {
    setErr('')
    setBusy(true)
    try {
      const r = await api<{ token: string; user: User } & { pending?: boolean; email?: string }>(path, 'POST', body)
      if (r.pending) {
        setPendingEmail(r.email || f.email)
        setCode('')
        setMode('code')
        return
      }
      token.set(r.token)
      setUser(r.user)
      nav(takeAfterLogin() ?? (r.user.quizDone ? '/' : '/quiz'), { replace: true })
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (mode === 'code') {
      enter('/register/confirm', { email: pendingEmail, code })
      return
    }
    if (mode === 'register' && (mismatch || !confirmPassword)) {
      setErr('Пароли не совпадают')
      return
    }
    enter(mode === 'login' ? '/login' : '/register', mode === 'register' ? { ...f, confirmPassword } : f)
  }

  function choose(next: 'choice' | 'login' | 'register' | 'code') {
    setErr('')
    setShowPassword(false)
    setConfirmPassword('')
    setMode(next)
  }
  return (
    <div className="screen gifto-auth">
      <div className="gifto-auth-decoration" aria-hidden="true" />
      <div className="gifto-auth-content" key={mode}>
        {mode !== 'choice' && (
          <button
            type="button"
            className="gifto-back"
            aria-label={translate('Назад')}
            disabled={busy}
            onClick={() => choose('choice')}
          >
            <Icon d={ICONS.back} w={1.8} />
          </button>
        )}
        <GiftoLogo />
        {mode === 'choice' ? (
          <div className="gifto-choice">
            <h1>{translate('Дарите радость тайно')}</h1>
            <button className="gifto-action" onClick={() => choose('login')}>
              {translate('Войти')}
            </button>
            <button className="gifto-action secondary" onClick={() => choose('register')}>
              {translate('Зарегистрироваться')}
            </button>
            <SocialLogin providers={providers} />
            {err && (
              <div className="error" role="alert">
                {translate(err)}
              </div>
            )}
          </div>
        ) : mode === 'code' ? (
          <>
            <h1>{translate('Подтвердите почту')}</h1>
            <form className="gifto-form" onSubmit={submit}>
              <p className="gifto-note">
                {translate('Мы отправили код на ')}
                <strong>{pendingEmail}</strong>
                {translate('. Если письма нет, проверьте «Спам».')}
              </p>
              <label>
                {translate('Код из письма')}
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                />
              </label>
              {err && (
                <div className="error" role="alert">
                  {translate(err)}
                </div>
              )}
              <button className="gifto-action" disabled={busy || code.length !== 6}>
                {busy ? translate('Подождите…') : translate('Подтвердить')}
              </button>
            </form>
            <button
              className="gifto-switch"
              disabled={busy}
              onClick={() => enter('/register', { ...f, confirmPassword })}
            >
              {translate('Отправить код ещё раз')}
            </button>
          </>
        ) : (
          <>
            <h1>{mode === 'login' ? translate('С возвращением!') : translate('Создать аккаунт')}</h1>
            <form className="gifto-form" onSubmit={submit}>
              {mode === 'register' && (
                <label>
                  {translate('Имя')}
                  <input
                    required
                    value={f.name}
                    onChange={set('name')}
                    placeholder={translate('Твоё имя')}
                    autoComplete="given-name"
                  />
                </label>
              )}
              <label>
                {translate('Электронная почта')}
                <input
                  required
                  type="email"
                  value={f.email}
                  onChange={set('email')}
                  placeholder="mail@example.com"
                  autoComplete="email"
                />
              </label>
              <label>
                {translate('Пароль')}
                <span className="gifto-password">
                  <input
                    required
                    minLength={mode === 'register' ? 6 : undefined}
                    type={showPassword ? 'text' : 'password'}
                    value={f.password}
                    onChange={set('password')}
                    placeholder={translate('От 6 символов')}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? translate('Скрыть пароль') : translate('Показать пароль')}
                  >
                    {showPassword ? translate('Скрыть') : translate('Показать')}
                  </button>
                </span>
              </label>
              {mode === 'register' && (
                <>
                  <label>
                    {translate('Подтверждение пароля')}
                    <input
                      required
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value)
                        setErr('')
                      }}
                      autoComplete="new-password"
                      placeholder={translate('Повтори пароль')}
                      aria-invalid={!!confirmPassword && mismatch}
                      aria-describedby="password-match"
                    />
                  </label>
                  <span id="password-match" className={mismatch ? 'match-error' : 'match-ok'} aria-live="polite">
                    {confirmPassword
                      ? mismatch
                        ? translate('Пароли не совпадают')
                        : translate('Пароли совпадают')
                      : ''}
                  </span>
                </>
              )}
              {mode === 'register' && (
                <p className="gifto-note">{translate('Телефон, адрес и вишлист можно заполнить позже в профиле.')}</p>
              )}
              {err && (
                <div className="error" role="alert">
                  {translate(err)}
                </div>
              )}
              <button
                className="gifto-action"
                disabled={busy || (mode === 'register' && (mismatch || !confirmPassword))}
              >
                {busy
                  ? translate('Подождите…')
                  : mode === 'login'
                    ? translate('Войти')
                    : translate('Зарегистрироваться')}
              </button>
            </form>
            <button
              className="gifto-switch"
              disabled={busy}
              onClick={() => choose(mode === 'login' ? 'register' : 'login')}
            >
              {mode === 'login' ? translate('Нет аккаунта? Зарегистрироваться') : translate('Уже есть аккаунт? Войти')}
            </button>
            <SocialLogin providers={providers} />
            {demoOn && mode === 'login' && (
              <details className="gifto-demo">
                <summary>{translate('Демо-аккаунты')}</summary>
                {demo().map((d) => (
                  <button
                    key={d.email}
                    disabled={busy}
                    onClick={() => enter('/login', { email: d.email, password: '123456' })}
                  >
                    <Avatar name={d.avatar} size={28} />
                    {d.name}
                  </button>
                ))}
              </details>
            )}
          </>
        )}
        <nav className="gifto-legal" aria-label={translate('Документы')}>
          <Link to="/privacy">{translate('Политика конфиденциальности')}</Link>
          <Link to="/terms">{translate('Условия использования')}</Link>
        </nav>
      </div>
    </div>
  )
}

// Вход через Google и Telegram: обычные ссылки, дальше сервер сам ведёт через страницу провайдера
function SocialLogin({ providers }: { providers: AuthOptions }) {
  if (!providers.google && !providers.telegram) return null
  return (
    <div className="gifto-social">
      <span className="gifto-social-label">{translate('или')}</span>
      {providers.google && (
        <a className="gifto-social-btn" href="/api/auth/google/start">
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path
              fill="#FFC107"
              d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
            />
            <path
              fill="#FF3D00"
              d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
            />
            <path
              fill="#4CAF50"
              d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
            />
            <path
              fill="#1976D2"
              d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
            />
          </svg>
          {translate('Войти через Google')}
        </a>
      )}
      {providers.telegram && providers.telegramBot && (
        <TelegramButton bot={providers.telegramBot} botId={providers.telegramBotId ?? null} />
      )}
    </div>
  )
}

type TgUser = Record<string, string | number>
type TgLogin = {
  auth: (o: { bot_id: number; request_access?: string; lang?: string }, cb: (u: TgUser | false) => void) => void
}
const tgLogin = () => (window as unknown as { Telegram?: { Login?: TgLogin } }).Telegram?.Login

// Своя кнопка Telegram в том же виде, что и Google. Окно входа открывает официальный скрипт Telegram
// (Telegram.Login.auth), а подписанные данные уходят на тот же /api/auth/telegram/widget, что и у виджета.
// Если скрипт не загрузился или нет id бота, показываем стандартный виджет, чтобы вход не пропал
function TelegramButton({ bot, botId }: { bot: string; botId: number | null }) {
  const [ready, setReady] = useState(!!tgLogin())
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!botId || tgLogin()) return
    const s = document.createElement('script')
    s.async = true
    s.src = 'https://telegram.org/js/telegram-widget.js?22'
    s.onload = () => (tgLogin() ? setReady(true) : setFailed(true))
    s.onerror = () => setFailed(true)
    document.head.appendChild(s)
  }, [botId])
  if (!botId || failed) return <TelegramWidget bot={bot} />
  const open = () =>
    tgLogin()?.auth({ bot_id: botId, request_access: 'write', lang: language() === 'en' ? 'en' : 'ru' }, (u) => {
      if (!u) return
      const q = new URLSearchParams()
      for (const [k, v] of Object.entries(u)) if (v !== undefined && v !== null) q.set(k, String(v))
      window.location.href = '/api/auth/telegram/widget?' + q.toString()
    })
  return (
    <button type="button" className="gifto-social-btn telegram" onClick={open} disabled={!ready}>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="currentColor"
          d="M21.9 4.3 18.7 19.4c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.1 1.4 11.6c-1-.3-1-1 .2-1.5L20.5 2.9c.9-.3 1.6.2 1.4 1.4z"
        />
      </svg>
      {translate('Войти через Telegram')}
    </button>
  )
}

// Официальная кнопка Telegram Login Widget (запасной вариант). После входа Telegram сам вернёт на /api/auth/telegram/widget
// с подписанными данными. Домен сайта должен быть указан у бота в @BotFather → Bot Settings → Domain
function TelegramWidget({ bot }: { bot: string }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const s = document.createElement('script')
    s.async = true
    s.src = 'https://telegram.org/js/telegram-widget.js?22'
    s.setAttribute('data-telegram-login', bot)
    s.setAttribute('data-size', 'large')
    s.setAttribute('data-radius', '26')
    s.setAttribute('data-userpic', 'false')
    // Разрешить боту писать в личку: туда приходят уведомления
    s.setAttribute('data-request-access', 'write')
    s.setAttribute('data-lang', 'ru')
    s.setAttribute('data-auth-url', window.location.origin + '/api/auth/telegram/widget')
    el.appendChild(s)
    return () => {
      el.innerHTML = ''
    }
  }, [bot])
  return <div className="gifto-telegram-widget" ref={box} />
}
