import { useEffect, useRef, useState } from 'react'
import { tr } from '../language'
import { CATEGORIES } from '../data'

// Свои категории хранятся прямо текстом рядом с кодами (books, tech…): всё, чего нет в CATEGORIES, считается своей
export const CUSTOM_MAX = 40
const customIcon = (no?: boolean) => (no ? '🚫' : '✨')
export const categoryIcon = (k: string, no?: boolean) => CATEGORIES[k]?.[0] ?? customIcon(no)
export const categoryLabel = (k: string) => CATEGORIES[k]?.[1] ?? k

export function CategoryChip({
  k,
  no,
  pressed,
  onClick,
}: {
  k: string
  no?: boolean
  pressed: boolean
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      className={'chip' + (no ? ' no' : '')}
      aria-pressed={pressed}
      disabled={!onClick}
      onClick={onClick}
    >
      <span className="e" aria-hidden="true">
        {categoryIcon(k, no)}
      </span>
      <span className="t">{categoryLabel(k)}</span>
    </button>
  )
}

// Список чипсов: в режиме выбора показывает базовые категории, свои категории и кнопку «+»
export default function CategoryChips({
  keys,
  selected,
  no,
  editable,
  onToggle,
  onAdd,
}: {
  keys: string[]
  selected: string[]
  no?: boolean
  editable: boolean
  onToggle: (k: string) => void
  onAdd: (k: string) => void
}) {
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (adding) input.current?.focus({ preventScroll: true })
  }, [adding])
  const custom = selected.filter((k) => !CATEGORIES[k])
  const shown = editable ? [...keys, ...custom] : selected

  const add = () => {
    const label = text.replace(/\s+/g, ' ').trim().slice(0, CUSTOM_MAX)
    if (label) {
      // «книги» и «Книги» — это уже существующая категория, а не новая
      const known = Object.keys(CATEGORIES).find((c) => categoryLabel(c).toLowerCase() === label.toLowerCase())
      const k = known ?? label
      const dup = selected.find((x) => categoryLabel(x).toLowerCase() === label.toLowerCase())
      if (!dup) onAdd(k)
    }
    setText('')
    setAdding(false)
  }

  return (
    <div className="chips">
      {shown.map((k) => (
        <CategoryChip
          key={k}
          k={k}
          no={no}
          pressed={selected.includes(k)}
          onClick={editable ? () => onToggle(k) : undefined}
        />
      ))}
      {editable &&
        (adding ? (
          <form
            className={'chip-add-form' + (no ? ' no' : '')}
            onSubmit={(e) => {
              e.preventDefault()
              add()
            }}
          >
            <input
              ref={input}
              value={text}
              maxLength={CUSTOM_MAX}
              onChange={(e) => setText(e.target.value)}
              onBlur={add}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setText('')
                  setAdding(false)
                }
              }}
              placeholder={
                no
                  ? tr('Например, духи', 'Мысалы, әтір', 'For example, perfume')
                  : tr('Например, аниме', 'Мысалы, аниме', 'For example, anime')
              }
              aria-label={
                no
                  ? tr('Своя категория: не дарить', 'Өз санатыңыз: сыйламау', 'Your category: do not gift')
                  : tr('Своя категория', 'Өз санатыңыз', 'Your own category')
              }
            />
            <button type="submit" className="chip-add-ok" onMouseDown={(e) => e.preventDefault()}>
              {tr('Добавить', 'Қосу', 'Add')}
            </button>
          </form>
        ) : (
          <button
            type="button"
            className={'chip chip-add' + (no ? ' no' : '')}
            onClick={() => setAdding(true)}
            disabled={selected.length >= 40}
            aria-label={
              no
                ? tr('Добавить, что не дарить', 'Сыйламайтын нәрсені қосу', 'Add what not to gift')
                : tr('Добавить свою категорию', 'Өз санатыңызды қосу', 'Add your own category')
            }
          >
            <span className="e" aria-hidden="true">
              +
            </span>
            <span className="t">{tr('Своё', 'Өзім', 'Other')}</span>
          </button>
        ))}
    </div>
  )
}
