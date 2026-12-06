import { useEffect, useState } from 'react'
import { api, type SantaCardData } from '../api'
import { tr, translate } from '../language'

type Design = SantaCardData['design']
const DESIGNS: { id: Design; emoji: string; label: () => string }[] = [
  { id: 'snow', emoji: '❄️', label: () => tr('Снежная', 'Қарлы', 'Snowy') },
  { id: 'tree', emoji: '🎄', label: () => tr('Ёлка', 'Шырша', 'Tree') },
  { id: 'gift', emoji: '🎁', label: () => tr('Подарок', 'Сыйлық', 'Gift') },
  { id: 'heart', emoji: '❤️', label: () => tr('Сердце', 'Жүрек', 'Heart') },
]
const emojiOf = (d: Design) => DESIGNS.find((x) => x.id === d)?.emoji ?? '❄️'

// Сама открытка: одна разметка и для предпросмотра Санты, и для анимации у получателя
export function PostCard({ card, from }: { card: SantaCardData; from?: string | null }) {
  return (
    <div className={'postcard postcard-' + card.design}>
      <span className="postcard-emoji" aria-hidden="true">
        {emojiOf(card.design)}
      </span>
      <p className="postcard-text">{card.body}</p>
      <span className="postcard-sign">
        {from
          ? tr(`Ваш Тайный Санта, ${from}`, `Сіздің Құпия Аяз атаңыз, ${from}`, `Your Secret Santa, ${from}`)
          : tr('Ваш Тайный Санта', 'Сіздің Құпия Аяз атаңыз', 'Your Secret Santa')}
      </span>
    </div>
  )
}

// Санта пишет открытку получателю. Получатель увидит её в день вручения, имя Санты не показывается
export function CardComposer({
  groupId,
  card,
  exchangeOpen,
  onSaved,
}: {
  groupId: number
  card: SantaCardData | null | undefined
  exchangeOpen: boolean
  onSaved: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState(card?.body ?? '')
  const [design, setDesign] = useState<Design>(card?.design ?? 'snow')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!editing) {
      setBody(card?.body ?? '')
      setDesign(card?.design ?? 'snow')
    }
  }, [card, editing])

  const save = async () => {
    setBusy(true)
    setErr('')
    try {
      await api('/groups/' + groupId + '/card', 'PUT', { body, design })
      setEditing(false)
      onSaved()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    setBusy(true)
    try {
      await api('/groups/' + groupId + '/card', 'DELETE')
      setEditing(false)
      onSaved()
    } finally {
      setBusy(false)
    }
  }

  const hint = exchangeOpen
    ? tr(
        'День вручения уже наступил: получатель увидит открытку сразу. Ваше имя не покажем.',
        'Сыйлық күні келді: алушы ашықхатты бірден көреді. Атыңыз көрсетілмейді.',
        'Gift day is here: your recipient sees the card right away. Your name stays hidden.',
      )
    : tr(
        'Получатель откроет её в день вручения. Ваше имя не покажем.',
        'Алушы оны сыйлық күні ашады. Атыңыз көрсетілмейді.',
        'Your recipient opens it on gift day. Your name stays hidden.',
      )

  if (!editing)
    return (
      <div className="card stack card-composer">
        <h2>{tr('Открытка получателю', 'Алушыға ашықхат', 'Card for your recipient')}</h2>
        {card ? (
          <>
            <PostCard card={card} />
            <span className="muted small">{hint}</span>
            <button className="btn ghost block" onClick={() => setEditing(true)}>
              {tr('Изменить открытку', 'Ашықхатты өзгерту', 'Edit the card')}
            </button>
          </>
        ) : (
          <>
            <span className="muted small">
              {tr(
                'Напишите тёплое пожелание. В день вручения получатель откроет конверт с вашей открыткой.',
                'Жылы тілек жазыңыз. Сыйлық күні алушы конвертті ашады.',
                'Write a warm wish. On gift day your recipient opens an envelope with your card.',
              )}
            </span>
            <button className="btn pine block" onClick={() => setEditing(true)}>
              ✉️ {tr('Написать открытку', 'Ашықхат жазу', 'Write a card')}
            </button>
          </>
        )}
      </div>
    )

  return (
    <div className="card stack card-composer">
      <h2>{tr('Открытка получателю', 'Алушыға ашықхат', 'Card for your recipient')}</h2>
      <div className="card-designs" role="radiogroup" aria-label={tr('Оформление', 'Безендіру', 'Design')}>
        {DESIGNS.map((d) => (
          <button
            key={d.id}
            type="button"
            role="radio"
            aria-checked={design === d.id}
            className={'card-design postcard-' + d.id}
            onClick={() => setDesign(d.id)}
          >
            <span aria-hidden="true">{d.emoji}</span>
            {d.label()}
          </button>
        ))}
      </div>
      <textarea
        className="box-input"
        rows={5}
        maxLength={600}
        autoFocus
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={tr(
          'Например: пусть новый год принесёт много тепла, смеха и исполненных желаний!',
          'Мысалы: жаңа жыл көп жылулық, күлкі және орындалған тілектер әкелсін!',
          'For example: may the new year bring lots of warmth, laughter and wishes come true!',
        )}
      />
      <span className="muted small">
        {body.length}/600 · {hint}
      </span>
      {body.trim() && <PostCard card={{ body: body.trim(), design }} />}
      {err && <div className="error">{translate(err)}</div>}
      <button className="btn pine block" disabled={busy || !body.trim()} onClick={save}>
        {tr('Сохранить открытку', 'Ашықхатты сақтау', 'Save the card')}
      </button>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 18 }}>
        <button className="link" onClick={() => setEditing(false)}>
          {translate('Отмена')}
        </button>
        {card && (
          <button className="link" disabled={busy} onClick={remove}>
            {translate('Удалить')}
          </button>
        )}
      </div>
    </div>
  )
}

// Получатель: конверт открывается, открытка выезжает и падают снежинки
export function CardReveal({ card, onClose }: { card: SantaCardData & { from: string | null }; onClose: () => void }) {
  const [stage, setStage] = useState<'closed' | 'open'>('closed')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const t = setTimeout(() => setStage('open'), 450)
    return () => {
      window.removeEventListener('keydown', onKey)
      clearTimeout(t)
    }
  }, [onClose])
  return (
    <div
      className={'card-reveal-bg stage-' + stage}
      role="dialog"
      aria-modal="true"
      aria-label={tr('Открытка от Тайного Санты', 'Құпия Аяз атадан ашықхат', 'A card from your Secret Santa')}
      onClick={onClose}
    >
      <div className="card-reveal-flakes" aria-hidden="true">
        {Array.from({ length: 14 }, (_, i) => (
          <span key={i} style={{ left: `${(i * 7.3) % 100}%`, animationDelay: `${(i % 7) * 0.35}s` }}>
            {i % 3 ? '❄' : '✦'}
          </span>
        ))}
      </div>
      <div className="card-reveal" onClick={(e) => e.stopPropagation()}>
        {/* 1) клапан открывается, 2) листок выезжает, 3) конверт уходит вниз, 4) открытка раскрывается */}
        <div className="envelope" aria-hidden="true">
          <div className="envelope-back" />
          <div className={'envelope-letter postcard-' + card.design}>{emojiOf(card.design)}</div>
          <div className="envelope-front" />
          <div className="envelope-flap" />
          <div className="envelope-seal">✦</div>
        </div>
        <div className="card-reveal-postcard">
          <PostCard card={card} from={card.from} />
          <button className="btn mustard block card-reveal-close" onClick={onClose} autoFocus>
            {tr('Спасибо, Санта!', 'Рақмет, Аяз ата!', 'Thank you, Santa!')}
          </button>
        </div>
      </div>
    </div>
  )
}
