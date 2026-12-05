export const routes = []
function express() {
  const a = { use() {}, listen() {} }
  for (const m of ['get', 'post', 'patch', 'put', 'delete']) a[m] = (p, ...handlers) => routes.push({ m, p, handlers })
  return a
}
express.json = () => () => {}
export default express
export function call(m, p, token, body = {}) {
  const actual = p.split('/')
  const route = routes.find(
    (r) =>
      r.m === m &&
      r.p.split('/').length === actual.length &&
      r.p.split('/').every((x, i) => x.startsWith(':') || x === actual[i]),
  )
  if (!route) throw Error('missing ' + m + ' ' + p)
  const params = {}
  route.p.split('/').forEach((x, i) => {
    if (x.startsWith(':')) params[x.slice(1)] = actual[i]
  })
  const req = { params, body, query: body, headers: { authorization: 'Bearer ' + token, host: 'gifto.test' } }
  let status = 200,
    data,
    redirected = ''
  const res = {
    status(n) {
      status = n
      return this
    },
    json(x) {
      data = x
      return this
    },
    redirect(code, url) {
      status = code
      redirected = url
      return this
    },
  }
  let i = 0
  function next() {
    route.handlers[i++](req, res, next)
  }
  next()
  // Геттеры: у асинхронных обработчиков ответ появляется позже, тест ждёт и читает снова
  return {
    get status() {
      return status
    },
    get data() {
      return data
    },
    redirect: () => redirected,
  }
}
