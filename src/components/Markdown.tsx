import type { ReactNode } from 'react'

// Небольшой Markdown для ответов эльфа: **жирный**, *курсив*, `код`, [ссылка](https://…),
// списки «- », «* », «• », «1. » и заголовки «# ». Без innerHTML: всё собирается из React-элементов
const INLINE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g

function inline(text: string, key: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    const k = key + '-' + i
    if (/^(\*\*|__).+\1$/.test(part)) return <strong key={k}>{inline(part.slice(2, -2), k)}</strong>
    if (/^\*.+\*$/.test(part)) return <em key={k}>{inline(part.slice(1, -1), k)}</em>
    if (/^`.+`$/.test(part)) return <code key={k}>{part.slice(1, -1)}</code>
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/)
    if (link)
      return (
        <a key={k} href={link[2]} target="_blank" rel="noopener noreferrer">
          {link[1]}
        </a>
      )
    return part
  })
}

type Block = { kind: 'p' | 'h' | 'ul' | 'ol'; lines: string[] }
const BULLET = /^\s*[-*•]\s+/
const NUMBER = /^\s*\d+[.)]\s+/

export default function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks: Block[] = []
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd()
    const last = blocks[blocks.length - 1]
    if (!line.trim()) {
      blocks.push({ kind: 'p', lines: [] })
      continue
    }
    if (/^#{1,6}\s+/.test(line)) blocks.push({ kind: 'h', lines: [line.replace(/^#{1,6}\s+/, '')] })
    else if (BULLET.test(line)) {
      if (last?.kind === 'ul') last.lines.push(line.replace(BULLET, ''))
      else blocks.push({ kind: 'ul', lines: [line.replace(BULLET, '')] })
    } else if (NUMBER.test(line)) {
      if (last?.kind === 'ol') last.lines.push(line.replace(NUMBER, ''))
      else blocks.push({ kind: 'ol', lines: [line.replace(NUMBER, '')] })
    } else if (last?.kind === 'p') last.lines.push(line)
    else blocks.push({ kind: 'p', lines: [line] })
  }
  return (
    <div className={className}>
      {blocks
        .filter((b) => b.lines.length)
        .map((b, i) => {
          const k = 'b' + i
          if (b.kind === 'h')
            return (
              <p key={k}>
                <strong>{inline(b.lines[0], k)}</strong>
              </p>
            )
          if (b.kind === 'ul' || b.kind === 'ol') {
            const List = b.kind
            return (
              <List key={k}>
                {b.lines.map((l, j) => (
                  <li key={j}>{inline(l, k + j)}</li>
                ))}
              </List>
            )
          }
          return (
            <p key={k}>
              {b.lines.map((l, j) => (
                <span key={j}>
                  {j > 0 && <br />}
                  {inline(l, k + j)}
                </span>
              ))}
            </p>
          )
        })}
    </div>
  )
}
