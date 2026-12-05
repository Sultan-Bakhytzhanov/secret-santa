import { useLanguage } from '../language'
import { translate, locale } from '../language'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, token, type User } from '../api'
import { useUser } from '../App'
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

  const [mode, setMode] = useState<'choice' | 'login' | 'register'>('choice')
  const [showPassword, setShowPassword] = useState(false)
  const [f, setF] = useState({ name: '', phone: '', email: '', address: '', password: '' })
  const [confirmPassword, setConfirmPassword] = useState('')
  // Демо-вход: в разработке всегда, на сервере — пока там включён SEED_DEMO=1 (до защиты)
  const [demoOn, setDemoOn] = useState(import.meta.env.DEV)
  useEffect(() => {
    if (import.meta.env.DEV) return
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => setDemoOn(h.demo === true))
      .catch(() => {})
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
      const r = await api<{ token: string; user: User }>(path, 'POST', body)
      token.set(r.token)
      setUser(r.user)
      nav(r.user.quizDone ? '/' : '/quiz', { replace: true })
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (mode === 'register' && (mismatch || !confirmPassword)) {
      setErr('Пароли не совпадают')
      return
    }
    enter(mode === 'login' ? '/login' : '/register', mode === 'register' ? { ...f, confirmPassword } : f)
  }

  function choose(next: 'choice' | 'login' | 'register') {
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
          </div>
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
      </div>
    </div>
  )
}
