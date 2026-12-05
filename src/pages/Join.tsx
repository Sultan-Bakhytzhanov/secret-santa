import { useLanguage } from '../language'
import { translate, locale, tr } from '../language'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, fmtDate, fmtMoney, type Group } from '../api'
import { Header, Initial, TabBar } from '../components/ui'

export default function Join() {
  useLanguage()

  const { code = '' } = useParams()
  const nav = useNavigate()
  const [g, setG] = useState<Group | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    api<Group>('/groups/code/' + code)
      .then((g) => (g.already ? nav('/g/' + g.id, { replace: true }) : setG(g)))
      .catch((e) => setErr(e.message))
  }, [code, nav])

  async function join() {
    try {
      const r = await api<{ id: number }>('/groups/join', 'POST', { code })
      nav('/g/' + r.id, { replace: true })
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  return (
    <div className="screen">
      <Header titleKey="Приглашение" sub={translate('код ') + code} onBack={() => nav('/')} />
      <main className="scroll pad" style={{ paddingTop: 24 }}>
        {err && <div className="error">{translate(err)}</div>}
        {g && (
          <div
            className="card"
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12,
              textAlign: 'center',
              padding: 24,
            }}
          >
            <Initial text={g.name} id={g.id} size={64} />
            <span className="muted">
              {tr(
                `${g.organizerName} зовёт вас в группу`,
                `${g.organizerName} сізді топқа шақырады`,
                `${g.organizerName} invites you to the group`,
              )}
            </span>
            <h2 className="title">{g.name}</h2>
            <span>
              {fmtDate(g.date)} · {fmtMoney(g.budget, g.budgetMin)} ·{' '}
              {tr(`${g.members} уже внутри`, `${g.members} қатысушы қосылды`, `${g.members} joined`)}
            </span>
            {g.status === 'drawn' ? (
              <div className="error">{translate('Жеребьёвка уже прошла, вступить нельзя')}</div>
            ) : (
              <button className="btn red block" onClick={join}>
                {translate('Вступить')}
              </button>
            )}
          </div>
        )}
      </main>
      <TabBar />
    </div>
  )
}
