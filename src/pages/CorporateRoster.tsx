import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { tr, translate, useLanguage } from '../language'
import { Icon, ICONS } from '../components/ui'

type Invite = { id: number; name: string; email: string; joined: boolean }
// CSV from Excel: UTF-8, comma or semicolon (also tab-separated), quoted cells.
export function parseRoster(text: string) {
  text = text.replace(/^\uFEFF/, '')
  const first = text.split(/\r?\n/)[0] || ''
  const delimiter = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ','
  const rows: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && c === delimiter) {
      row.push(cell.trim())
      cell = ''
    } else if (!quoted && (c === '\n' || c === '\r')) {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell.trim())
      if (row.some(Boolean)) rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (quoted) throw Error(tr('Незакрытые кавычки в CSV', 'CSV файлында жабылмаған тырнақша', 'Unclosed CSV quote'))
  row.push(cell.trim())
  if (row.some(Boolean)) rows.push(row)
  const header = rows[0]?.map((x) => x.toLowerCase()) || []
  const emailCol = header.findIndex((x) =>
    ['email', 'e-mail', 'почта', 'электронная почта', 'электрондық пошта'].includes(x),
  )
  const nameCol = header.findIndex((x) => ['name', 'имя', 'фио', 'аты', 'аты-жөні'].includes(x))
  if (emailCol >= 0 && nameCol >= 0) rows.shift()
  if (
    !rows.length ||
    rows.length > 200 ||
    rows.some(
      (r) =>
        r.length !== 2 ||
        !r[emailCol >= 0 && nameCol >= 0 ? emailCol : 1]?.includes('@') ||
        !r[emailCol >= 0 && nameCol >= 0 ? nameCol : 0],
    )
  )
    throw Error(
      tr(
        'Укажите две колонки: имя и email (до 200 строк)',
        'Екі бағанды көрсетіңіз: аты және email (200 жолға дейін)',
        'Use two columns: name and email (up to 200 rows)',
      ),
    )
  return rows.map((r) => ({
    name: r[emailCol >= 0 && nameCol >= 0 ? nameCol : 0],
    email: r[emailCol >= 0 && nameCol >= 0 ? emailCol : 1],
  }))
}
export default function CorporateRoster({
  id,
  code,
  open,
  capacity,
}: {
  id: number
  code: string
  open: boolean
  capacity: number
}) {
  useLanguage()
  const path = '/groups/' + id + '/import'
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [rows, R] = useState<Invite[]>([]),
    [err, E] = useState(''),
    [busy, B] = useState(false),
    [copied, C] = useState(false)
  useEffect(() => {
    const load = () =>
      api<Invite[]>(path)
        .then(R)
        .catch((e) => E(e.message))
    load()
    const t = setInterval(load, 10000)
    return () => clearInterval(t)
  }, [path])
  async function upload(file?: File) {
    if (!file) return
    B(true)
    E('')
    try {
      if (file.size > 256000) throw Error(tr('Файл слишком большой', 'Файл тым үлкен', 'File is too large'))
      R(await api<Invite[]>(path, 'POST', { rows: parseRoster(await file.text()) }))
    } catch (e) {
      E((e as Error).message)
    } finally {
      B(false)
    }
  }
  async function remove(i: number) {
    B(true)
    E('')
    try {
      R(await api<Invite[]>(path + '/' + i, 'DELETE'))
    } catch (e) {
      E((e as Error).message)
    } finally {
      B(false)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.origin + '/join/' + code)
      C(true)
    } catch {
      E(tr('Не удалось скопировать ссылку', 'Сілтемені көшіру мүмкін болмады', 'Could not copy link'))
    }
  }
  function sample() {
    const u = URL.createObjectURL(
      new Blob(['\uFEFFname;email\r\nEmployee 1;employee1@example.com\r\n'], { type: 'text/csv;charset=utf-8' }),
    )
    const a = document.createElement('a')
    a.href = u
    a.download = 'gifto-employees.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(u), 1000)
  }
  return (
    <section className="pad">
      <details className="card stack corporate-roster-card">
        <summary>{tr('Импорт сотрудников', 'Қызметкерлерді импорттау', 'Import employees')}</summary>
        <p className="muted small">
          {tr(
            'Загрузите CSV из Excel: имя и email. Список резервирует места, но сотрудники вступают самостоятельно по ссылке.',
            'Excel-ден CSV жүктеңіз: аты және email. Тізім орындарды сақтайды, қызметкерлер сілтеме арқылы өздері қосылады.',
            'Upload a CSV from Excel: name and email. Seats are reserved; employees join themselves via the link.',
          )}
        </p>
        <span className="small corporate-roster-meta">
          {tr('Вступили по списку', 'Тізім бойынша қосылды', 'Joined from roster')}:{' '}
          {rows.filter((r) => r.joined).length}/{rows.length} · {tr('Лимит', 'Шек', 'Limit')}: {capacity}
        </span>
        {open && (
          <>
            <div className="corporate-roster-actions">
              <button className="roster-action secondary" type="button" onClick={sample}>
                <span className="roster-icon">
                  <Icon d={ICONS.copy} size={18} />
                </span>
                <span className="grow">
                  <strong>{tr('Скачать шаблон CSV', 'CSV үлгісін жүктеу', 'Download CSV template')}</strong>
                  <small>{tr('Пример файла для Excel', 'Excel үшін үлгі файл', 'Example file for Excel')}</small>
                </span>
              </button>
              <input
                ref={fileRef}
                type="file"
                hidden
                accept=".csv,.tsv,text/csv"
                disabled={busy}
                onChange={(e) => {
                  const f = e.currentTarget.files?.[0]
                  e.currentTarget.value = ''
                  upload(f)
                }}
              />
              <button
                className="roster-action primary"
                type="button"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                <span className="roster-icon">
                  <Icon d={ICONS.plus} size={18} />
                </span>
                <span className="grow">
                  <strong>
                    {busy
                      ? tr('Загрузка…', 'Жүктелуде…', 'Uploading…')
                      : tr('Импортировать сотрудников', 'Қызметкерлерді импорттау', 'Import employees')}
                  </strong>
                  <small>{tr('CSV или TSV, UTF-8', 'CSV немесе TSV, UTF-8', 'CSV or TSV, UTF-8')}</small>
                </span>
              </button>
              <button className="roster-action secondary" type="button" onClick={copy}>
                <span className="roster-icon">
                  <Icon d={ICONS.send} size={18} />
                </span>
                <span className="grow">
                  <strong>
                    {copied
                      ? tr('Ссылка скопирована', 'Сілтеме көшірілді', 'Link copied')
                      : tr(
                          'Скопировать ссылку для сотрудников',
                          'Қызметкерлерге сілтемені көшіру',
                          'Copy employee invitation link',
                        )}
                  </strong>
                  <small>
                    {tr(
                      'Сотрудники вступают самостоятельно',
                      'Қызметкерлер өздері қосылады',
                      'Employees join on their own',
                    )}
                  </small>
                </span>
              </button>
            </div>
          </>
        )}
        {err && <div className="error">{translate(err)}</div>}
        <div className="corporate-roster-list" style={{ maxHeight: 280, overflowY: 'auto' }}>
          {rows.map((r) => (
            <div className="row" key={r.id} style={{ padding: '10px 0', gap: 10 }}>
              <div className="grow" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <strong>{r.name}</strong>
                <div className="small muted">{r.email}</div>
                <div className="small">
                  {r.joined
                    ? tr('В группе', 'Топта', 'Joined')
                    : tr('Ожидает вступления', 'Қосылуды күтуде', 'Pending')}
                </div>
              </div>
              {open && !r.joined && (
                <button
                  className="link roster-remove"
                  type="button"
                  disabled={busy}
                  onClick={() => remove(r.id)}
                  aria-label={tr('Удалить приглашение', 'Шақыруды жою', 'Remove invitation')}
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
      </details>
    </section>
  )
}
