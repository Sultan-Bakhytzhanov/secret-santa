import { translate, language, useLanguage } from './language'
import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { api, token, type User } from './api'
import Settings, { usePreferences } from './pages/Settings'
import Sprigs from './components/Sprigs'
import { Decor, Collections, Moments, GroupReveal } from './pages/Seasonal'
import { CalendarContext, useCalendarClock } from './calendar-context'
import Auth from './pages/Auth'
import GiftoIntro from './components/GiftoIntro'
import UpdateBanner from './components/UpdateBanner'
import { navDirection } from './components/motion'
import Quiz from './pages/Quiz'
import Home from './pages/Home'
import Join from './pages/Join'
import Group from './pages/Group'
import Profile from './pages/Profile'
import Chats from './pages/Chats'
import Wishlist from './pages/Wishlist'
import Elf from './pages/Elf'
import { Notifications, Support } from './pages/Extras'
import { Privacy, Terms } from './pages/Legal'

type Ctx = { lang: ReturnType<typeof language>; user: User | null; setUser: (u: User | null) => void }
const UserCtx = createContext<Ctx>({ lang: 'ru', user: null, setUser: () => {} })
export const useUser = () => useContext(UserCtx)

// Куда вернуть после входа: человек открыл приглашение (например, по QR) без аккаунта.
// sessionStorage переживает переход на Google и Telegram и обратно
const AFTER_LOGIN = 'gifto-after-login'
export const takeAfterLogin = () => {
  const p = sessionStorage.getItem(AFTER_LOGIN)
  sessionStorage.removeItem(AFTER_LOGIN)
  return p && p.startsWith('/join/') ? p : null
}
function ToAuth() {
  const loc = useLocation()
  if (loc.pathname.startsWith('/join/')) sessionStorage.setItem(AFTER_LOGIN, loc.pathname)
  return <Navigate to="/auth" replace />
}

export default function App() {
  const lang = useLanguage()
  const [user, setUser] = useState<User | null>(null)
  const [prefs] = usePreferences()
  const loc = useLocation()
  // Откуда пришли: от этого зависит, с какой стороны въезжает новая страница
  const lastPath = useRef(loc.pathname)
  const nav = useMemo(() => navDirection(lastPath.current, loc.pathname), [loc.pathname])
  useEffect(() => {
    lastPath.current = loc.pathname
  }, [loc.pathname])
  // Фоны вкладок грузим заранее, чтобы при первом переходе страница не мигала пустым фоном
  useEffect(() => {
    for (const name of ['home', 'chat', 'profile']) new Image().src = `/gifto/${name}.webp`
  }, [])
  const calendar = useCalendarClock()
  const { season } = calendar
  // Заставка один раз за сессию вкладки: при перезагрузке и при входе по прямой ссылке (/g/1, /chats…) её нет
  const [intro, setIntro] = useState(() => {
    const show =
      season === 'winter' &&
      prefs.motion &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !sessionStorage.getItem('gifto-intro-seen') &&
      ['/', '/auth'].includes(window.location.pathname)
    sessionStorage.setItem('gifto-intro-seen', '1')
    return show
  })
  const finishIntro = useCallback(() => setIntro(false), [])
  const [ready, setReady] = useState(!token.get())

  useEffect(() => {
    if (!token.get()) return
    api<User>('/me')
      .then(setUser)
      .catch(() => token.set(null))
      .finally(() => setReady(true))
  }, [])

  if (intro && season === 'winter')
    return (
      <div className="app" data-theme={prefs.theme} data-motion={prefs.motion} data-snow={prefs.snow}>
        <GiftoIntro onDone={finishIntro} />
      </div>
    )
  if (!ready)
    return (
      <div className="app">
        <div className="gifto-session" role="status">
          {translate('Проверяем вход…')}
        </div>
      </div>
    )
  const need = (el: JSX.Element) => (user ? el : <ToAuth />)

  return (
    <CalendarContext.Provider value={calendar}>
      <UserCtx.Provider value={{ lang, user, setUser }}>
        <div
          className="app gifto-shell"
          data-season={season}
          data-theme={prefs.theme}
          data-motion={prefs.motion}
          data-snow={prefs.snow}
          data-nav={nav}
          data-page={
            loc.pathname === '/'
              ? 'home'
              : loc.pathname === '/chats' || loc.pathname === '/elf'
                ? 'chat'
                : loc.pathname === '/auth'
                  ? 'auth'
                  : loc.pathname === '/profile' || loc.pathname === '/support'
                    ? 'profile'
                    : 'user'
          }
        >
          {user &&
            prefs.theme === 'festive' &&
            (season === 'winter' ? (
              <Sprigs key={loc.pathname} motion={prefs.motion && prefs.branches} snow={prefs.snow} />
            ) : (
              <Decor season={season} motion={prefs.motion} snow={prefs.snow} branches={prefs.branches} />
            ))}
          <UpdateBanner />
          <Routes>
            <Route path="/auth" element={user ? <Navigate to="/" replace /> : <Auth />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/quiz" element={need(<Quiz />)} />
            <Route path="/" element={need(user && !user.quizDone ? <Navigate to="/quiz" replace /> : <Home />)} />
            <Route path="/join/:code?" element={need(<Join />)} />
            <Route path="/g/:id/reveal" element={need(<GroupReveal />)} />
            <Route path="/g/:id" element={need(<Group />)} />
            <Route path="/wishlist" element={need(<Wishlist />)} />
            <Route path="/notifications" element={need(<Notifications />)} />
            <Route path="/collections" element={need(<Collections />)} />
            <Route path="/collections/:id" element={need(<Collections />)} />
            <Route path="/moments/:id" element={need(<Moments />)} />
            <Route path="/support" element={need(<Support />)} />
            <Route path="/settings" element={need(<Settings />)} />
            <Route path="/profile" element={need(<Profile />)} />
            <Route path="/chats" element={need(<Chats />)} />
            <Route path="/elf" element={need(<Elf />)} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </UserCtx.Provider>
    </CalendarContext.Provider>
  )
}
