import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { useUI } from '../context/UIContext'
import { knownProviders } from '../logic/indicators'
import { notifyExport } from '../services/exportExcel'
import {
  deleteRejection, exportRejections, groupBy, inconsistent, loadRejections, MissingTableError, parseRejectionsFile,
  reasonColor, REASONS, Rejection, saveRejection, saveRejections, UNITS,
} from '../services/rejections'
import { fmtShort, todayISO, weekEnd } from '../utils/date'
import { norm, uid } from '../utils/format'

const up = (s: string) => s.toUpperCase()
const dmy = (iso: string) => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }
const userTag = (email: string) => up(email.split('@')[0] || '')
const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SETIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']

type Period = 'semana' | 'mes' | 'todo'
const PERIODS: [Period, string][] = [['semana', 'Semana'], ['mes', 'Mes'], ['todo', 'Todo']]

/** Campo numérico opcional: '' = sin dato. */
const parseQty = (s: string) => (s.trim() === '' ? null : Number(s))
const validQty = (n: number | null) => n == null || (Number.isInteger(n) && n >= 0 && n <= 999999)

/* ---------- Formulario: nuevo / editar ---------- */
function RejForm({ r, list, onSave, onClose }: { r?: Rejection; list: Rejection[]; onSave: (x: Rejection) => Promise<boolean>; onClose: () => void }) {
  const { data } = useApp()
  const { session } = useAuth()
  const { toast, confirm } = useUI()
  const [date, setDate] = useState(r?.date ?? todayISO())
  const [provider, setProvider] = useState(r?.provider ?? '')
  const [guide, setGuide] = useState(r?.guide ?? '')
  const [product, setProduct] = useState(r?.product ?? '')
  const [ordered, setOrdered] = useState(r?.ordered != null ? String(r.ordered) : '')
  const [received, setReceived] = useState(r?.received != null ? String(r.received) : '')
  const [rejected, setRejected] = useState(r ? String(r.rejected) : '')
  const [reason, setReason] = useState(r?.reason ?? '')
  const [unit, setUnit] = useState(r?.unit ?? '')
  const [resp, setResp] = useState(r?.responsible ?? userTag(session?.user.email || ''))
  const [notes, setNotes] = useState(r?.notes ?? '')
  const provs = useMemo(() => [...new Set([...knownProviders(data), ...list.map(x => x.provider)])].sort((a, b) => a.localeCompare(b)), [data, list])
  const prods = useMemo(() => [...new Set(list.map(x => x.product))].sort((a, b) => a.localeCompare(b)), [list])

  const o = parseQty(ordered), rc = parseQty(received), rj = parseQty(rejected)
  const warn = rc != null && rj != null && rj > rc
  const diff = o != null && rc != null && o > rc ? o - rc : 0

  /** Al elegir FALTANTE con pedida y recibida, propone la diferencia como rechazada. */
  const onReason = (v: string) => {
    setReason(v)
    if (v === 'FALTANTE' && diff > 0 && rejected.trim() === '') setRejected(String(diff))
  }

  const save = async () => {
    const p = provider.trim(), pr = product.trim()
    if (!date) { toast('Elija la fecha.'); return false }
    if (date > todayISO()) { toast('La fecha no puede ser futura.'); return false }
    if (p.length < 2) { toast('Escriba el proveedor.'); return false }
    if (pr.length < 2) { toast('Escriba el producto.'); return false }
    if (!validQty(o) || !validQty(rc)) { toast('Las cantidades deben ser números enteros (0 o más).'); return false }
    if (rj == null || !Number.isInteger(rj) || rj < 1) { toast('Ingrese la cantidad rechazada (mayor a 0).'); return false }
    if (!reason) { toast('Elija el motivo del rechazo.'); return false }
    if (warn && !await confirm(`La cantidad rechazada (${rj}) es mayor que la recibida (${rc}). ¿Guardar de todas formas?`, 'Guardar')) return false
    return onSave({
      id: r?.id ?? uid(), date, provider: up(p), guide: up(guide.trim()), product: up(pr), ordered: o, received: rc, rejected: rj,
      reason, unit, responsible: up(resp.trim()), notes: up(notes.trim()), createdAt: r?.createdAt ?? new Date().toISOString(),
    })
  }

  return (
    <Modal wide title={r ? 'Editar rechazo' : 'Nuevo rechazo'} sub="Producto faltante, dañado o no conforme rechazado al proveedor."
      onClose={onClose} buttons={[{ label: 'Cancelar' }, { label: r ? 'Guardar cambios' : 'Registrar rechazo', cls: 'primary', onClick: save }]}>
      <div className="form-body rej-form" style={{ padding: 0 }}>
        <div className="field"><label htmlFor="jProd">Producto *</label>
          <input id="jProd" list="rejProdList" maxLength={150} autoComplete="off" autoFocus value={product} onChange={e => setProduct(up(e.target.value))} placeholder="Ej. GUANTES DE NITRILO" />
          <datalist id="rejProdList">{prods.map(p => <option key={p} value={p} />)}</datalist></div>
        <div className="field"><label htmlFor="jProv">Proveedor *</label>
          <input id="jProv" list="rejProvList" maxLength={120} autoComplete="off" value={provider} onChange={e => setProvider(up(e.target.value))} placeholder="Ej. GLORIA" />
          <datalist id="rejProvList">{provs.map(p => <option key={p} value={p} />)}</datalist></div>
        <div className="field"><label htmlFor="jGuide">N° Guía / Factura</label>
          <input id="jGuide" maxLength={40} autoComplete="off" value={guide} onChange={e => setGuide(up(e.target.value))} placeholder="Ej. F001-00234" /></div>

        <div className="field"><label htmlFor="jOrd">Cant. pedida</label>
          <input id="jOrd" type="number" inputMode="numeric" min={0} step={1} value={ordered} onChange={e => setOrdered(e.target.value)} placeholder="0" /></div>
        <div className="field"><label htmlFor="jRec">Cant. recibida</label>
          <input id="jRec" type="number" inputMode="numeric" min={0} step={1} value={received} onChange={e => setReceived(e.target.value)} placeholder="0" /></div>
        <div className="field"><label htmlFor="jRej">Cant. rechazada *</label>
          <input id="jRej" className="rej-input" type="number" inputMode="numeric" min={1} step={1} value={rejected} onChange={e => setRejected(e.target.value)} placeholder="0" /></div>

        <div className="field"><label htmlFor="jDate">Fecha *</label>
          <input id="jDate" type="date" max={todayISO()} value={date} onChange={e => setDate(e.target.value)} /></div>
        <div className="field span2"><label htmlFor="jReason">Motivo del rechazo *</label>
          <select id="jReason" value={reason} onChange={e => onReason(e.target.value)}>
            <option value="">Seleccione un motivo</option>
            {REASONS.map(m => <option key={m} value={m}>{m}</option>)}
          </select></div>

        <div className="field"><label htmlFor="jUnit">Factor</label>
          <select id="jUnit" value={unit} onChange={e => setUnit(e.target.value)}>
            <option value="">Seleccione</option>
            {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
          </select></div>
        <div className="field"><label htmlFor="jResp">Responsable</label>
          <input id="jResp" maxLength={60} value={resp} onChange={e => setResp(up(e.target.value))} /></div>
        <div className="field"><label htmlFor="jNotes">Observación</label>
          <input id="jNotes" maxLength={200} value={notes} onChange={e => setNotes(up(e.target.value))} placeholder="Lote, placa, detalle…" /></div>

        {warn && <div className="rej-warn span3"><Icon name="alert" size={15} />La cantidad rechazada es mayor que la recibida. Revise los números antes de guardar.</div>}
        {!warn && diff > 0 && <div className="rej-info span3"><Icon name="info" size={15} />Faltan <b>{diff}</b> respecto a lo pedido.
          {rejected.trim() === '' && <button type="button" className="btn ghost sm" onClick={() => { setRejected(String(diff)); if (!reason) setReason('FALTANTE') }}>Usar {diff} como faltante</button>}</div>}
      </div>
    </Modal>
  )
}

/* ---------- Vista principal ---------- */
export function RechazosView() {
  const { week } = useApp()
  const { readOnly } = useAuth()
  const { toast, confirm } = useUI()
  const [list, setList] = useState<Rejection[]>([])
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading')
  const [errMsg, setErrMsg] = useState('')
  const [form, setForm] = useState<{ r?: Rejection } | null>(null)
  const [period, setPeriod] = useState<Period>('mes')
  const [q, setQ] = useState('')
  const [fProv, setFProv] = useState('')
  const [fReason, setFReason] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    setState('loading')
    loadRejections().then(l => { setList(l); setState('ok') }, e => {
      if (e instanceof MissingTableError) setState('missing'); else { setErrMsg(e.message); setState('error') }
    })
  }, [])
  useEffect(load, [load])

  const persist = async (r: Rejection, msg: string) => {
    try {
      await saveRejection(r)
      setList(xs => xs.some(x => x.id === r.id) ? xs.map(x => (x.id === r.id ? r : x)) : [r, ...xs])
      toast(msg); return true
    } catch (e: any) { toast('No se pudo guardar: ' + e.message); return false }
  }
  const remove = async (r: Rejection) => {
    if (!await confirm(`¿Eliminar el rechazo de ${r.product} (${r.provider})? Esta acción no se puede deshacer.`, 'Eliminar')) return
    try { await deleteRejection(r.id); setList(xs => xs.filter(x => x.id !== r.id)); toast('Registro eliminado.') }
    catch (e: any) { toast('No se pudo eliminar: ' + e.message) }
  }
  const sig = (r: Rejection) => [r.date, norm(r.provider), norm(r.guide), norm(r.product), r.rejected].join('|')
  const onImport = async (file?: File) => {
    if (!file) return
    try {
      const rows = await parseRejectionsFile(file)
      if (!rows.length) return toast('No se encontraron registros. Use el Excel del Registro de Rechazos anterior.')
      const seen = new Set(list.map(sig))
      const nuevos = rows.filter(r => { const k = sig(r); if (seen.has(k)) return false; seen.add(k); return true })
      if (!nuevos.length) return toast('Todos los registros de ese archivo ya existen.')
      if (!await confirm(`Se importarán ${nuevos.length} registro(s)${rows.length > nuevos.length ? ` (${rows.length - nuevos.length} ya existían y se omiten)` : ''}. ¿Continuar?`, 'Importar')) return
      await saveRejections(nuevos); setList(xs => [...nuevos, ...xs]); toast(`${nuevos.length} registro(s) importados.`)
    } catch (e: any) { toast('No se pudo importar: ' + e.message) }
  }

  /* ---- periodo ---- */
  const today = todayISO(), month = today.slice(0, 7)
  const inPeriod = (d: string) => period === 'todo' || (period === 'mes' ? d.startsWith(month) : d >= week && d <= weekEnd(week))
  const periodLabel = period === 'todo' ? 'Todo el historial' : period === 'mes' ? `${MESES[+month.slice(5) - 1]} ${month.slice(0, 4)}` : `Semana ${fmtShort(week)} – ${fmtShort(weekEnd(week))}`
  const base = list.filter(r => inPeriod(r.date))

  /* ---- filtros de la tabla ---- */
  const nq = norm(q)
  const rows = base
    .filter(r => (!nq || norm(r.product).includes(nq) || norm(r.provider).includes(nq) || norm(r.guide).includes(nq))
      && (!fProv || r.provider === fProv) && (!fReason || r.reason === fReason))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))

  /* ---- indicadores (del periodo) ---- */
  const unidades = base.reduce((s, r) => s + r.rejected, 0)
  const nReason = (m: string) => base.filter(r => r.reason === m).length
  const byReason = useMemo(() => groupBy(base, r => r.reason), [base])
  const byProv = useMemo(() => groupBy(base, r => r.provider), [base])
  const maxR = Math.max(1, ...byReason.map(g => g.unidades)), maxP = Math.max(1, ...byProv.map(g => g.unidades))
  const provOpts = useMemo(() => [...new Set(list.map(r => r.provider))].sort((a, b) => a.localeCompare(b)), [list])
  const rowsUnits = rows.reduce((s, r) => s + r.rejected, 0)

  return (
    <>
      <div className="view-head"><span className="vh-ico rej"><Icon name="ban" size={24} /></span><div><h1>Control de rechazos</h1>
        <p>Productos faltantes, dañados o no conformes rechazados a los proveedores.</p></div>
        {state === 'ok' && <div className="no-print">
          {!readOnly && <><button className="btn primary" onClick={() => setForm({})}><Icon name="plus" size={15} />Nuevo rechazo</button>{' '}</>}
          <button className="btn green" onClick={() => rows.length ? notifyExport(exportRejections(rows, periodLabel), toast) : toast('No hay registros para exportar en este periodo.')}><Icon name="download" size={15} />Exportar Excel</button>{' '}
          {!readOnly && <><button className="btn ghost" onClick={() => fileRef.current?.click()} title="Importar el Excel del Registro de Rechazos anterior"><Icon name="upload" size={15} />Importar</button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={e => { onImport(e.target.files?.[0]); e.target.value = '' }} /></>}
        </div>}
      </div>

      {state === 'loading' && <div className="card"><div className="empty">Cargando registros…</div></div>}
      {state === 'error' && <div className="card"><div className="empty">No se pudieron cargar los registros: {errMsg}<br /><button className="btn ghost sm" onClick={load}>Reintentar</button></div></div>}
      {state === 'missing' && <div className="card"><div className="card-b loan-setup">
        <Icon name="database" size={28} />
        <div><b>Falta crear la tabla en Supabase.</b>
          <p>Abra Supabase → SQL Editor → New query, pegue el contenido del archivo <code>supabase/rechazos.sql</code> y pulse Run. Luego recargue esta página.</p>
          <button className="btn ghost sm" onClick={load}>Ya lo ejecuté, reintentar</button></div>
      </div></div>}

      {state === 'ok' && <>
        <div className="rej-period">
          <div className="seg" role="group">{PERIODS.map(([k, l]) => <button key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>)}</div>
          <span>{periodLabel}</span>
        </div>

        <div className="insights" style={{ marginBottom: 14 }}>
          <div className="insight-card"><div className="l">Total registros</div><div className="v">{base.length}</div>
            <div className="s">{byProv.length} proveedor{byProv.length === 1 ? '' : 'es'} con rechazos</div></div>
          <div className="insight-card loan-kpi due"><div className="l">Unid. rechazadas</div><div className="v">{unidades.toLocaleString('es-PE')}</div>
            <div className="s">{byProv[0] ? `más rechazos: ${byProv[0].name} (${byProv[0].unidades})` : 'sin rechazos en el periodo'}</div></div>
          <div className="insight-card"><div className="l">Faltantes</div><div className="v" style={{ color: reasonColor('FALTANTE') }}>{nReason('FALTANTE')}</div>
            <div className="s">registros por faltante</div></div>
          <div className="insight-card"><div className="l">Dañados</div><div className="v" style={{ color: reasonColor('PRODUCTO DAÑADO') }}>{nReason('PRODUCTO DAÑADO')}</div>
            <div className="s">registros por producto dañado</div></div>
        </div>

        <div className="loan-grid rej-grid">
          <div className="card">
            <div className="card-h"><h3><Icon name="pie" size={16} />Por motivo</h3><span className="hint">unidades · clic para filtrar</span></div>
            {byReason.length ? <div className="loan-board">
              {byReason.map(g => (
                <button key={g.name} type="button" className={'loan-board-r' + (fReason === g.name ? ' on' : '')} onClick={() => setFReason(f => (f === g.name ? '' : g.name))}>
                  <span className="n"><i className="rej-dot" style={{ background: reasonColor(g.name) }} />{g.name}<small>{g.registros} registro{g.registros === 1 ? '' : 's'}</small></span>
                  <span className="bar"><i style={{ width: (g.unidades / maxR) * 100 + '%', background: reasonColor(g.name), boxShadow: 'none' }} /></span>
                  <span className="rej-num">{g.unidades}</span>
                </button>))}
            </div> : <div className="empty">Sin rechazos en este periodo.</div>}
          </div>
          <div className="card">
            <div className="card-h"><h3><Icon name="truck" size={16} />Por proveedor</h3><span className="hint">unidades · clic para filtrar</span></div>
            {byProv.length ? <div className="loan-board">
              {byProv.map(g => (
                <button key={g.name} type="button" className={'loan-board-r' + (fProv === g.name ? ' on' : '')} onClick={() => setFProv(f => (f === g.name ? '' : g.name))}>
                  <span className="n">{g.name}<small>{g.registros} registro{g.registros === 1 ? '' : 's'}</small></span>
                  <span className="bar"><i className="rej-bar" style={{ width: (g.unidades / maxP) * 100 + '%' }} /></span>
                  <span className="rej-num">{g.unidades}</span>
                </button>))}
            </div> : <div className="empty">Sin rechazos en este periodo.</div>}
          </div>
        </div>

        <div className="toolbar" style={{ marginTop: 14 }}>
          <label className="search grow"><Icon name="search" size={15} /><input placeholder="Buscar producto, proveedor o guía…" value={q} onChange={e => setQ(e.target.value)} /></label>
          <select value={fProv} onChange={e => setFProv(e.target.value)} aria-label="Proveedor">
            <option value="">Todos los proveedores</option>{provOpts.map(p => <option key={p} value={p}>{p}</option>)}</select>
          <select value={fReason} onChange={e => setFReason(e.target.value)} aria-label="Motivo">
            <option value="">Todos los motivos</option>{REASONS.map(m => <option key={m} value={m}>{m}</option>)}</select>
        </div>

        <div className="card"><div className="tblwrap"><table className="t loan-t rej-t">
          <thead><tr>
            <th className="c">N°</th><th>Fecha</th><th>Proveedor</th><th>N° Guía</th><th>Producto</th>
            <th className="r">Pedida</th><th className="r">Recibida</th><th className="r">Rechazada</th><th>Motivo</th><th>Factor</th><th>Responsable</th><th></th>
          </tr></thead>
          <tbody>
            {rows.length ? rows.map((r, i) => {
              const bad = inconsistent(r)
              return (
                <tr key={r.id} className={bad ? 'rej-bad' : undefined}>
                  <td className="c muted">{i + 1}</td>
                  <td className="nowrap">{dmy(r.date)}</td>
                  <td className="prov">{r.provider}</td>
                  <td>{r.guide ? <span className="loan-guide">{r.guide}</span> : <span className="muted">—</span>}</td>
                  <td className="rej-prod" title={r.notes || undefined}>{r.product}{r.notes && <Icon name="info" size={12} className="loan-note-ico" />}</td>
                  <td className="r">{r.ordered ?? '—'}</td>
                  <td className="r">{r.received ?? '—'}</td>
                  <td className="r"><span className="rej-qty">{r.rejected}</span>{bad && <span title="Rechazada mayor que recibida"><Icon name="alert" size={14} className="rej-alert" /></span>}</td>
                  <td>{r.reason ? <span className="rej-reason" style={{ ['--c' as any]: reasonColor(r.reason) }}>{r.reason}</span> : <span className="muted">—</span>}</td>
                  <td>{r.unit || '—'}</td>
                  <td>{r.responsible || '—'}</td>
                  <td>{!readOnly && <div className="loan-actions">
                    <button className="icon-btn" title="Editar" aria-label="Editar" onClick={() => setForm({ r })}><Icon name="edit" size={15} /></button>
                    <button className="icon-btn del" title="Eliminar" aria-label="Eliminar" onClick={() => remove(r)}><Icon name="trash" size={15} /></button>
                  </div>}</td>
                </tr>)
            }) : <tr><td colSpan={12} className="empty">{list.length ? 'Ningún registro coincide con el periodo o los filtros.' : 'Aún no hay rechazos registrados. Pulse "Nuevo rechazo" para empezar.'}</td></tr>}
          </tbody>
          {rows.length > 0 && <tfoot><tr><td colSpan={7}>{rows.length} registro(s)</td><td className="r"><span className="rej-qty">{rowsUnits.toLocaleString('es-PE')}</span></td><td colSpan={4}>unidades rechazadas en la lista</td></tr></tfoot>}
        </table></div></div>
      </>}

      {form && <RejForm r={form.r} list={list} onClose={() => setForm(null)}
        onSave={x => persist(x, form.r ? 'Rechazo actualizado.' : 'Rechazo registrado.')} />}
    </>
  )
}
