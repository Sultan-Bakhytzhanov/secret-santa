export const TAB_ORDER = ['/chats', '/', '/profile']
export const tabIndex = (path: string) => TAB_ORDER.indexOf(path)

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

let lastTab = -1
export const takeLastTab = () => lastTab
export const rememberTab = (i: number) => {
  lastTab = i
}
