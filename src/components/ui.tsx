import { useLanguage } from '../language'
import { translate, locale } from '../language'
import { tr } from '../language'
import { NavLink, useLocation } from 'react-router-dom'
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { rememberTab, tabIndex, takeLastTab } from './motion'

const C = {
  pine: '#1E4A31',
  blue: '#2C4A7A',
  mustard: '#E3B23C',
  red: '#BE2A2F',
  brown: '#7A5230',
  sage: '#4F6B5B',
  card: '#FFF8EA',
  ink: '#1A1A17',
}

// Векторные праздничные аватары: единая палитра и силуэты, читаемые в 28–76 px.
const AV: Record<string, [string, ReactNode]> = {
  tree: [
    C.pine,
    <>
      <path d="M21 32h6v7h-6z" fill="#BE9163" />
      <path d="M24 9 34 23h-5l9 12H10l9-12h-5z" fill="#B6D1A9" />
      <path d="M24 9v26H10l9-12h-5z" fill="#E6EED5" />
      <path d="m16 28 15-7M14 34l19-8" stroke="#FFF8EA" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="24" cy="18" r="1.8" fill="#DAB264" />
      <circle cx="19" cy="30" r="2" fill="#C84A45" />
      <circle cx="30" cy="30" r="1.8" fill="#DAB264" />
      <path d="m24 4 1.3 3.2 3.4.3-2.6 2.2.8 3.3-2.9-1.8-2.9 1.8.8-3.3-2.6-2.2 3.4-.3z" fill="#F2CF81" />
    </>,
  ],
  snow: [
    C.blue,
    <>
      <path d="m15 27-6-5m24 5 6-5" stroke="#D6AE78" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="24" cy="31" r="10" fill="#D5E6ED" />
      <circle cx="22" cy="29" r="8" fill="#FFF8EA" />
      <circle cx="24" cy="18" r="7.7" fill="#FFF8EA" />
      <path d="M16 13h16M20 13V6h9v7" stroke="#182C4D" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19 11h11" stroke="#D6AE78" strokeWidth="1.8" />
      <circle cx="21" cy="17" r="1.2" fill="#283B4F" />
      <circle cx="27" cy="17" r="1.2" fill="#283B4F" />
      <path d="m24 19 6 1-6 2z" fill="#D99149" />
      <path d="M17 24q7 3 14 0l-1 4q-7 3-12 0zM28 27l3 8 3-2-3-7z" fill="#BF4345" />
      <circle cx="24" cy="32" r="1.4" fill="#526B78" />
      <circle cx="24" cy="36" r="1.4" fill="#526B78" />
    </>,
  ],
  star: [
    C.mustard,
    <>
      <path d="M24 7 29 18l12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z" fill="#A97529" />
      <path d="M24 5 29 17l12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z" fill="#FFF3CD" />
      <path d="m24 5 1 19 16-6-9 8 3 12-11-6-11 6 8-14-14-6 12-1z" fill="#E9BC61" />
      <path d="M24 8v13M10 19l12 5" stroke="#FFF8EA" strokeWidth="1.4" strokeLinecap="round" />
    </>,
  ],
  mitten: [
    C.red,
    <>
      <path d="M15 34 12 20c-2-7 1-13 7-14 7-1 12 4 12 11v5l4-4c3-3 8 1 5 5l-7 9-2 6H16z" fill="#A52A36" />
      <path d="M15 33 12 19c-1-7 2-12 8-12s11 4 11 11v5l4-5c3-3 7 1 4 5l-7 9-1 4H16z" fill="#FFF1D8" />
      <rect x="15" y="30" width="18" height="10" rx="2.5" fill="#D7A963" />
      <path d="M17 32h14M19 34v4m4-4v4m4-4v4m4-4v4" stroke="#FFF1D8" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M22 12v14m-6-10 12 7m0-7-12 7" stroke="#A92F39" strokeWidth="1.7" strokeLinecap="round" />
      <path d="m20 14 2 2 2-2m-4 10 2-2 2 2" stroke="#A92F39" strokeWidth="1.2" fill="none" strokeLinecap="round" />
    </>,
  ],
  bell: [
    C.brown,
    <>
      <circle cx="24" cy="10" r="3" fill="none" stroke="#F4D18B" strokeWidth="2" />
      <circle cx="24" cy="35" r="4" fill="#F4D18B" />
      <path d="M24 12c-7 0-10 6-10 12 0 4-2 7-5 9h30c-3-2-5-5-5-9 0-6-3-12-10-12z" fill="#E8B85F" />
      <path d="M24 12c-7 0-10 6-10 12 0 4-2 7-5 9h15z" fill="#FFE5A5" />
      <path d="M11 33h26" stroke="#F9D893" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M24 13c-9-9-14 1-3 3l3-3c9-9 14 1 3 3z" fill="#BD3D42" />
      <circle cx="24" cy="14" r="2" fill="#DC6460" />
    </>,
  ],
  gift: [
    C.sage,
    <>
      <rect x="10" y="20" width="28" height="19" rx="3" fill="#E8D6B3" />
      <path d="M24 20h14v16q0 3-3 3H24z" fill="#C9B18A" />
      <rect x="8" y="15" width="32" height="8" rx="2.5" fill="#FFF1D8" />
      <path d="M21 15h6v24h-6z" fill="#B93F44" />
      <path
        d="M24 15c-8 0-12-3-10-6 3-5 9 1 10 6 1-5 7-11 10-6 2 3-2 6-10 6z"
        fill="none"
        stroke="#EBC478"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="m24 15-7 9m7-9 7 9" stroke="#EBC478" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="24" cy="15" r="2.6" fill="#F7D792" />
      <path d="M13 27v8" stroke="#FFF1D8" strokeWidth="1.5" strokeLinecap="round" />
    </>,
  ],
}
export const AVATAR_KEYS = Object.keys(AV)

export function Avatar({ name = 'tree', size = 48 }: { name?: string; size?: number }) {
  useLanguage()

  if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(name))
    return (
      <img
        src={name}
        alt={translate('Аватар')}
        style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
      />
    )
  const [bg, art] = AV[name] || AV.tree
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ flexShrink: 0, display: 'block' }}>
      <circle cx="24" cy="24" r="24" fill={bg} />
      <circle cx="24" cy="24" r="22.8" fill="none" stroke="#FFF8EA" strokeOpacity=".20" strokeWidth=".8" />
      {art}
    </svg>
  )
}

const GROUP_COLORS = [C.pine, C.blue, C.brown, C.red, C.sage]
export function Initial({ text, id = 0, size = 48 }: { text: string; id?: number; size?: number }) {
  useLanguage()

  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: GROUP_COLORS[id % GROUP_COLORS.length],
        color: C.card,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'var(--display)',
        fontSize: size * 0.4,
        flexShrink: 0,
      }}
    >
      {text.trim()[0]?.toUpperCase()}
    </span>
  )
}

// Свои иконки: квадратные концы линий, острые углы
export function Icon({ d, size = 22, w = 2.2 }: { d: string; size?: number; w?: number }) {
  useLanguage()

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={w}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  )
}
export const ICONS = {
  sparkle: 'M12 3l2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6L12 3zM20 2v4m-2-2h4',
  gift: 'M3 8h18v5H3zM5 13v8h14v-8M12 8v13M12 8c-8 0-8-7-3-5 2 1 3 5 3 5s1-4 3-5c5-2 5 5-3 5',
  users: 'M9 11a4 4 0 1 0 0-8a4 4 0 0 0 0 8M2 21v-2a7 7 0 0 1 14 0v2M17 3a4 4 0 0 1 0 8M18 13a6 6 0 0 1 4 6v2',
  home: 'M3 10l9-7 9 7v10h-6v-7H9v7H3z',
  headset:
    'M3 13v-2a9 9 0 0 1 18 0v2M3 13h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM21 13h-3a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2zM19 20v1a2 2 0 0 1-2 2h-5',
  send: 'M3 3l19 9-19 9 4-9-4-9Zm4 9h15',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  settings: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M9 2h6l1 3 3 1 3 4-2 2 2 2-3 4-3 1-1 3H9l-1-3-3-1-3-4 2-2-2-2 3-4 3-1z',
  back: 'M19 12H5m7-7-7 7 7 7',
  plus: 'M12 4v16M4 12h16',
  chat: 'M4 4h16v12H10l-5 4v-4H4z',
  user: 'M8 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0M4 21c0-4 4-6 8-6s8 2 8 6',
  close: 'M6 6l12 12M18 6L6 18',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  shuffle: 'M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  phone: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2zM16 16h2v2h-2z',
}

export function TabBar() {
  useLanguage()
  const current = tabIndex(useLocation().pathname)
  // Подсветка вкладки переезжает с прошлой вкладки на новую (меню перерисовывается вместе со страницей)
  const [shift] = useState(() => {
    const prev = takeLastTab()
    return prev >= 0 && current >= 0 ? prev - current : 0
  })
  useEffect(() => {
    rememberTab(current)
    return () => rememberTab(-1)
  }, [current])

  return (
    <nav
      className="tabbar"
      aria-label={translate('Основная навигация')}
      style={{ '--tab-shift': shift } as CSSProperties}
    >
      {current >= 0 && <span className="tab-pill" aria-hidden="true" style={{ gridColumn: current + 1 }} />}
      <NavLink to="/chats">
        <Icon d={ICONS.chat} size={24} />
        {translate('Чаты')}
      </NavLink>
      <NavLink to="/" end aria-label={tr('Главная: группы', 'Басты бет: топтар', 'Home: groups')}>
        <Icon d={ICONS.home} size={24} />
        {translate('Главная')}
      </NavLink>
      <NavLink to="/profile">
        <Icon d={ICONS.user} size={24} />
        {translate('Профиль')}
      </NavLink>
    </nav>
  )
}

// Вязаная полоса: ёлки между клетчатыми рядами или зигзаг
export function Knit({ kind = 'trees', bg = C.pine }: { kind?: 'trees' | 'zigzag'; bg?: string }) {
  useLanguage()

  const id = useId().replace(/:/g, '')
  const cream = '#F3EAD7'
  if (kind === 'zigzag')
    return (
      <svg className="knit" height="24" aria-hidden="true">
        <defs>
          <pattern id={'z' + id} width="16" height="16" patternUnits="userSpaceOnUse">
            <rect x="0" y="0" width="4" height="4" fill={cream} />
            <rect x="4" y="4" width="4" height="4" fill={cream} />
            <rect x="8" y="8" width="4" height="4" fill={cream} />
            <rect x="12" y="4" width="4" height="4" fill={cream} />
          </pattern>
        </defs>
        <rect width="100%" height="24" fill={bg} />
        <rect y="4" width="100%" height="16" fill={`url(#z${id})`} />
      </svg>
    )
  return (
    <svg className="knit" height="56" aria-hidden="true">
      <defs>
        <pattern id={'t' + id} width="28" height="28" patternUnits="userSpaceOnUse">
          <rect x="12" y="0" width="4" height="4" fill={cream} />
          <rect x="8" y="4" width="12" height="4" fill={cream} />
          <rect x="4" y="8" width="20" height="4" fill={cream} />
          <rect x="8" y="12" width="12" height="4" fill={cream} />
          <rect x="4" y="16" width="20" height="4" fill={cream} />
          <rect x="12" y="20" width="4" height="4" fill={C.mustard} />
        </pattern>
        <pattern id={'c' + id} width="8" height="8" patternUnits="userSpaceOnUse">
          <rect width="4" height="4" fill={C.red} />
          <rect x="4" y="4" width="4" height="4" fill={C.red} />
        </pattern>
      </defs>
      <rect width="100%" height="56" fill={bg} />
      <rect width="100%" height="8" fill={`url(#c${id})`} />
      <rect x="4" y="16" width="100%" height="28" fill={`url(#t${id})`} />
      <rect y="48" width="100%" height="8" fill={`url(#c${id})`} />
    </svg>
  )
}

export function Header({
  title,
  titleKey,
  sub,
  subKey,
  onBack,
  right,
  tone = 'green',
}: {
  title?: string
  titleKey?: string
  sub?: string
  subKey?: string
  onBack?: () => void
  right?: ReactNode
  tone?: 'green' | 'red'
}) {
  useLanguage()

  return (
    <div className={'knit-top' + (tone === 'red' ? ' red' : '')}>
      <header className="header">
        {onBack && (
          <button className="icon-btn back-round" aria-label={translate('Назад')} onClick={onBack}>
            <Icon d={ICONS.back} w={1.8} />
          </button>
        )}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
            paddingLeft: onBack ? 0 : 8,
          }}
        >
          <h1>{titleKey !== undefined ? translate(titleKey) : title}</h1>
          {(subKey !== undefined || sub) && (
            <span className="sub">{subKey !== undefined ? translate(subKey) : sub}</span>
          )}
        </div>
        {right}
      </header>
      <Knit kind="zigzag" bg={tone === 'red' ? C.red : C.pine} />
    </div>
  )
}
