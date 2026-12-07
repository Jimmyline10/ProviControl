import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { supabase } from '../services/supabase'

/** Proveedores registrados en DockTime (sistema de citas), consultados en vivo vía /api/docktime-proveedores. */
type Estado = 'active' | 'pending' | 'suspended'
interface Proveedor {
  id: string; ruc: string; razonSocial: string; nombreComercial: string | null; direccion: string | null; telefono: string | null
  estado: Estado; registradoEl: string; usuarios: number; citas: number
  contacto: { nombre: string; correo: string; telefono: string | null } | null
}
interface Respuesta {
  items: Proveedor[]; page: number; limit: number; total: number
  totals: { total: number; active: number; pending: number; suspended: number }; generadoEl: string
}

const ESTADO_LBL: Record<Estado, [string, string]> = { active: ['Activo', 'g'], pending: ['Pendiente', 'o'], suspended: ['Suspendido', 'r'] }
const FILTROS: ['todos' | Estado, string][] = [['todos', 'Todos'], ['active', 'Activos'], ['pending', 'Pendientes'], ['suspended', 'Suspendidos']]
const Q_RE = /^[\p{L}\p{N} .,&'-]*$/u
const LIMIT = 20
const REFRESH_MS = 60_000

const fmtFecha = (iso: string) => new Date(iso).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' })
const fmtHora = (iso: string) => new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })

export function DockTimeView() {
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [estado, setEstado] = useState<'todos' | Estado>('todos')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Respuesta | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const reqId = useRef(0)

  const qError = q.length > 80 ? 'Máximo 80 caracteres.' : !Q_RE.test(q) ? 'Use solo letras, números, espacios y . , & \' -' : null
  const rucParcial = /^\d+$/.test(q.trim()) && q.trim().length > 11 ? 'El RUC tiene 11 dígitos.' : null

  // Búsqueda con espera (300 ms) para no consultar en cada tecla; solo si el texto es válido.
  useEffect(() => {
    if (qError || rucParcial) return
    const t = setTimeout(() => { setTerm(q.trim()); setPage(1) }, 300)
    return () => clearTimeout(t)
  }, [q, qError, rucParcial])

  const load = useCallback(async (silent = false) => {
    const id = ++reqId.current
    if (!silent) setLoading(true)
    try {
      const { data: s } = await supabase.auth.getSession()
      const token = s.session?.access_token
      if (!token) throw new Error('Sesión expirada. Vuelva a iniciar sesión.')
      const qs = new URLSearchParams({ estado, page: String(page), limit: String(LIMIT) })
      if (term) qs.set('q', term)
      const r = await fetch(`/api/docktime-proveedores?${qs}`, { headers: { Authorization: `Bearer ${token}` } })
      const body = await r.json().catch(() => null)
      if (!r.ok || !body) throw new Error(body?.error || (r.status === 404 ? 'El servicio de integración no está disponible en este entorno.' : 'No se pudo conectar con DockTime.'))
      if (id === reqId.current) { setData(body as Respuesta); setError(null) }
    } catch (e) {
      if (id === reqId.current) setError(e instanceof Error ? e.message : 'No se pudo conectar con DockTime.')
    } finally {
      if (id === reqId.current) setLoading(false)
    }
  }, [estado, page, term])

  useEffect(() => { load() }, [load])
  // Actualización automática (en vivo) mientras la pestaña está visible.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(true) }, REFRESH_MS)
    return () => clearInterval(t)
  }, [load])

  const tot = data?.totals
  const pages = data ? Math.max(1, Math.ceil(data.total / LIMIT)) : 1
  const filtering = !!term || estado !== 'todos'

  return (
    <>
      <div className="view-head">
        <span className="vh-ico"><Icon name="handshake" size={24} /></span>
        <div><h1>Gestión de proveedores · DockTime</h1><p>Empresas registradas en el sistema de citas DockTime, sincronizadas en vivo.</p></div>
        <button className="btn ghost sm" onClick={() => load()} disabled={loading}><Icon name="cloud" size={14} />{loading ? 'Actualizando…' : 'Actualizar'}</button>
      </div>

      <div className="insights" style={{ marginBottom: 14 }}>
        <div className="insight-card"><div className="l">Registrados</div><div className="v">{tot?.total ?? '—'}</div><div className="s">empresas en DockTime</div></div>
        <div className="insight-card"><div className="l">Activos</div><div className="v" style={{ color: 'var(--green)' }}>{tot?.active ?? '—'}</div><div className="s">pueden agendar citas</div></div>
        <div className="insight-card"><div className="l">Pendientes</div><div className="v" style={{ color: 'var(--orange)' }}>{tot?.pending ?? '—'}</div><div className="s">esperan aprobación</div></div>
        <div className="insight-card"><div className="l">Suspendidos</div><div className="v" style={{ color: 'var(--red)' }}>{tot?.suspended ?? '—'}</div><div className="s">sin acceso al sistema</div></div>
      </div>

      <div className="toolbar">
        <label className="search grow">
          <Icon name="search" size={15} />
          <input
            placeholder="Buscar por razón social, nombre comercial o RUC…"
            value={q}
            maxLength={80}
            onChange={e => setQ(e.target.value)}
            aria-invalid={!!(qError || rucParcial)}
            aria-label="Buscar proveedor"
          />
        </label>
        <div className="seg" role="radiogroup" aria-label="Filtrar por estado">
          {FILTROS.map(([k, l]) => (
            <button key={k} role="radio" aria-checked={estado === k} className={estado === k ? 'on' : ''} onClick={() => { setEstado(k); setPage(1) }}>{l}</button>))}
        </div>
        {filtering && <button className="btn ghost sm" onClick={() => { setQ(''); setTerm(''); setEstado('todos'); setPage(1) }}><Icon name="x" size={13} />Quitar filtros</button>}
      </div>
      {(qError || rucParcial) && <p className="note" style={{ color: 'var(--red)', marginTop: -6, marginBottom: 10 }}>{qError || rucParcial}</p>}

      {error && (
        <div className="banner warn" style={{ marginBottom: 14, display: 'flex', gap: 10, alignItems: 'center' }}>
          <Icon name="alert" size={16} /><span style={{ flex: 1 }}>{error}</span>
          <button className="btn ghost sm" onClick={() => load()}>Reintentar</button>
        </div>)}

      <div className="card"><div className="tblwrap"><table className="t">
        <thead><tr>
          <th className="c">#</th><th>Proveedor</th><th>RUC</th><th>Contacto</th><th className="r">Usuarios</th><th className="r">Citas</th><th className="c">Registrado</th><th className="c">Estado</th>
        </tr></thead>
        <tbody>
          {loading && !data ? (
            <tr><td colSpan={8} className="empty">Conectando con DockTime…</td></tr>
          ) : data?.items.length ? data.items.map((p, i) => {
            const [lbl, tone] = ESTADO_LBL[p.estado]
            const isOpen = open === p.id
            return [
              <tr key={p.id} className="click" onClick={() => setOpen(isOpen ? null : p.id)} aria-expanded={isOpen}>
                <td className="c">{(data.page - 1) * LIMIT + i + 1}</td>
                <td className="prov">{p.razonSocial}{p.nombreComercial && <div className="note" style={{ fontSize: 12 }}>{p.nombreComercial}</div>}</td>
                <td style={{ fontFamily: 'var(--font-mono)' }}>{p.ruc}</td>
                <td>{p.contacto ? <>{p.contacto.nombre}<div className="note" style={{ fontSize: 12 }}>{p.contacto.correo}</div></> : '—'}</td>
                <td className="r">{p.usuarios}</td>
                <td className="r"><b>{p.citas}</b></td>
                <td className="c">{fmtFecha(p.registradoEl)}</td>
                <td className="c"><span className={'pill ' + tone}>{lbl}</span></td>
              </tr>,
              isOpen && (
                <tr key={p.id + '-d'}><td colSpan={8} style={{ background: 'rgba(255,255,255,.03)' }}>
                  <div className="formgrid" style={{ padding: '6px 4px' }}>
                    <div><div className="note">Dirección</div><b>{p.direccion || 'No registrada'}</b></div>
                    <div><div className="note">Teléfono empresa</div><b>{p.telefono || '—'}</b></div>
                    <div><div className="note">Teléfono contacto</div><b>{p.contacto?.telefono || '—'}</b></div>
                    <div><div className="note">Correo contacto</div>{p.contacto ? <a href={`mailto:${p.contacto.correo}`}>{p.contacto.correo}</a> : '—'}</div>
                  </div>
                </td></tr>),
            ]
          }) : (
            <tr><td colSpan={8} className="empty">{filtering ? 'Ningún proveedor coincide con la búsqueda o el filtro.' : 'Aún no hay proveedores registrados en DockTime.'}</td></tr>
          )}
        </tbody>
      </table></div></div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, gap: 10, flexWrap: 'wrap' }}>
        <p className="note">
          {data ? <>Mostrando {data.items.length} de {data.total} · Actualizado {fmtHora(data.generadoEl)} · se actualiza cada minuto</> : ' '}
        </p>
        {pages > 1 && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button className="btn ghost sm" disabled={page <= 1 || loading} onClick={() => setPage(p => p - 1)}><Icon name="left" size={14} />Anterior</button>
            <span className="note">Página {page} de {pages}</span>
            <button className="btn ghost sm" disabled={page >= pages || loading} onClick={() => setPage(p => p + 1)}>Siguiente<Icon name="right" size={14} /></button>
          </div>)}
      </div>
    </>
  )
}
