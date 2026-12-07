/**
 * Función serverless (Vercel) · Puente seguro ProviControl → DockTime.
 *
 * 1. Verifica que quien llama tenga una sesión válida de ProviControl (token de Supabase).
 * 2. Valida los filtros recibidos.
 * 3. Consulta la API de integración de DockTime con la clave secreta, que NUNCA llega al navegador.
 *
 * Variables de entorno en Vercel (proyecto ProviControl):
 *   DOCKTIME_API_URL  → p. ej. https://docktime-six.vercel.app
 *   DOCKTIME_API_KEY  → la misma INTEGRATION_API_KEY configurada en DockTime
 *   VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY → ya existentes
 */
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })

const ESTADOS = new Set(['todos', 'active', 'pending', 'suspended'])
const Q_RE = /^[\p{L}\p{N} .,&'-]{0,80}$/u

async function currentUser(token) {
  const url = process.env.VITE_SUPABASE_URL
  const anon = process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !anon || !token) return null
  const r = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: anon } })
  return r.ok ? r.json() : null
}

export async function GET(request) {
  const auth = request.headers.get('authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  const user = await currentUser(token).catch(() => null)
  if (!user?.id) return json({ error: 'Sesión no válida. Vuelva a iniciar sesión.' }, 401)
  if (user.app_metadata?.role === 'seguridad') return json({ error: 'Su rol no tiene acceso a este módulo.' }, 403)

  const base = (process.env.DOCKTIME_API_URL || '').trim().replace(/\/+$/, '')
  const key = (process.env.DOCKTIME_API_KEY || '').trim()
  if (!base.startsWith('https://') || !key) return json({ error: 'La conexión con DockTime no está configurada.' }, 503)

  const sp = new URL(request.url).searchParams
  const q = (sp.get('q') || '').trim()
  const estado = sp.get('estado') || 'todos'
  const page = Number(sp.get('page') || 1)
  const limit = Number(sp.get('limit') || 20)
  if (!Q_RE.test(q)) return json({ error: 'La búsqueda contiene caracteres no permitidos (máx. 80).' }, 400)
  if (!ESTADOS.has(estado)) return json({ error: 'Estado no válido.' }, 400)
  if (!Number.isInteger(page) || page < 1 || page > 10000) return json({ error: 'Página no válida.' }, 400)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return json({ error: 'Límite no válido.' }, 400)

  const qs = new URLSearchParams({ estado, page: String(page), limit: String(limit) })
  if (q) qs.set('q', q)

  try {
    const r = await fetch(`${base}/api/integracion/proveedores?${qs}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10000),
    })
    const body = await r.json().catch(() => ({ error: 'Respuesta inválida de DockTime.' }))
    return json(body, r.status)
  } catch {
    return json({ error: 'DockTime no respondió a tiempo. Intente nuevamente.' }, 504)
  }
}
