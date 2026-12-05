// Направление перехода между страницами для CSS-анимаций (styles.css, блок «Плавные переходы»).
// Вкладки нижнего меню идут слева направо: Чаты, Главная, Профиль. Остальные страницы «глубже» вкладок.
export const TAB_ORDER = ['/chats', '/', '/profile']
export const tabIndex = (path: string) => TAB_ORDER.indexOf(path)

// right: новая страница въезжает справа, left: слева, up: просто проявляется снизу
export function navDirection(from: string, to: string): 'right' | 'left' | 'up' {
  if (from === to) return 'up'
  const a = tabIndex(from),
    b = tabIndex(to)
  if (a >= 0 && b >= 0) return b > a ? 'right' : 'left'
  const depth = (i: number) => (i >= 0 ? 0 : 1)
  if (depth(b) > depth(a)) return 'right'
  if (depth(b) < depth(a)) return 'left'
  return 'up'
}

// Какая вкладка была активна, пока нижнее меню было на экране. Нужна, чтобы подсветка
// переехала со старой вкладки на новую. Ушли на страницу без меню — забываем
let lastTab = -1
export const takeLastTab = () => lastTab
export const rememberTab = (i: number) => {
  lastTab = i
}
