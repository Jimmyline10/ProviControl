import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { useUI } from '../context/UIContext'
import { knownProviders } from '../logic/indicators'
import { notifyExport } from '../services/exportExcel'
import {
  ageOf, ageTone, balanceOf, deleteLoan, exportLoans, lastReturnDate, loadLoans, LOAN_ST, LoanReturn, LoanStatus,
  MissingTableError, PALLET_TYPES, PalletLoan, parseLoansFile, pendingByProvider, returnedOf, saveLoan, saveLoans, statusOf,
} from '../services/palletLoans'
import { fmtShort, nowHM, todayISO } from '../utils/date'
import { norm, uid } from '../utils/format'

const up = (s: string) => s.toUpperCase()
const dmy = (iso: string) => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }
const userTag = (email: string) => up(email.split('@')[0] || '')

type EstadoF = 'abiertos' | LoanStatus | 'todos'
const ESTADOS: [EstadoF, string][] = [['abiertos', 'Por devolver'], ['pendiente', 'Pendientes'], ['parcial', 'Parciales'], ['devuelto', 'Devueltos'], ['todos', 'Todos']]

/* ---------- Formulario: ingreso / edición ---------- */
function LoanForm({ l, list, onSave, onClose }: { l?: PalletLoan; list: PalletLoan[]; onSave: (x: PalletLoan) => Promise<boolean>; onClose: () => void }) {
  const { data } = useApp()
  const { session } = useAuth()
  const { toast } = useUI()
  const [date, setDate] = useState(l?.date ?? todayISO())
  const [time, setTime] = useState(l?.time ?? nowHM())
  const [provider, setProvider] = useState(l?.provider ?? '')
  const [guide, setGuide] = useState(l?.guide ?? '')
  const [qty, setQty] = useState(l ? String(l.qty) : '')
  const [type, setType] = useState(l?.palletType || PALLET_TYPES[0])
  const [resp, setResp] = useState(l?.responsible ?? userTag(session?.user.email || ''))
  const [notes, setNotes] = useState(l?.notes ?? '')
  const provs = useMemo(() => [...new Set([...knownProviders(data), ...list.map(x => x.provider)])].sort((a, b) => a.localeCompare(b)), [data, list])
  const types = useMemo(() => [...new Set([...PALLET_TYPES, ...list.map(x => x.palletType).filter(Boolean)])], [list])
  const returned = l ? returnedOf(l) : 0

  const save = async () => {
    const p = provider.trim(), g = guide.trim(), n = Number(qty)
    if (!date) { toast('Elija la fecha de ingreso.'); return false }
    if (date > todayISO()) { toast('La fecha de ingreso no puede ser futura.'); return false }
    if (p.length < 2) { toast('Escriba el nombre del proveedor.'); return false }
    if (!g) { toast('Ingrese el N° de guía del proveedor.'); return false }
    if (!Number.isInteger(n) || n < 1 || n > 9999) { toast('La cantidad debe ser un número entero mayor a 0.'); return false }
    if (n < returned) { toast(`Ya se devolvieron ${returned} pallets; la cantidad no puede ser menor.`); return false }
    if (list.some(x => x.id !== l?.id && norm(x.provider) === norm(p) && norm(x.guide) === norm(g))) {
      toast(`Ya existe un registro de ${p} con la guía ${g}.`); return false
    }
    const loan: PalletLoan = {
      id: l?.id ?? uid(), date, time, provider: up(p), guide: up(g), qty: n, palletType: type, responsible: up(resp.trim()),
      notes: up(notes.trim()), returns: l?.returns ?? [], createdAt: l?.createdAt ?? new Date().toISOString(),
    }
    return onSave(loan)
  }

  return (
    <Modal title={l ? 'Editar ingreso de pallets' : 'Registrar ingreso de pallets'}
      sub={l ? `Guía ${l.guide} · ${returned} de ${l.qty} devueltos` : 'Queda como PENDIENTE hasta que el proveedor se lleve sus pallets.'}
      onClose={onClose} buttons={[{ label: 'Cancelar' }, { label: l ? 'Guardar cambios' : 'Registrar ingreso', cls: 'primary', onClick: save }]}>
      <div className="form-body" style={{ padding: 0 }}>
        <div className="form-2col">
          <div className="field"><label htmlFor="lDate">Fecha de ingreso *</label>
            <input id="lDate" type="date" max={todayISO()} value={date} onChange={e => setDate(e.target.value)} /></div>
          <div className="field"><label htmlFor="lTime">Hora</label>
            <input id="lTime" type="time" value={time} onChange={e => setTime(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="lProv">Proveedor *</label>
          <input id="lProv" list="loanProvList" maxLength={120} autoComplete="off" autoFocus value={provider}
            onChange={e => setProvider(up(e.target.value))} placeholder="Nombre del proveedor" />
          <datalist id="loanProvList">{provs.map(p => <option key={p} value={p} />)}</datalist></div>
        <div className="field"><label htmlFor="lGuide">N° de guía (del proveedor) *</label>
          <input id="lGuide" maxLength={40} autoComplete="off" value={guide} onChange={e => setGuide(up(e.target.value))} placeholder="Ej. G-000123" /></div>
        <div className="form-2col">
          <div className="field"><label htmlFor="lQty">Cantidad de pallets *</label>
            <input id="lQty" type="number" inputMode="numeric" min={Math.max(1, returned)} step={1} value={qty} onChange={e => setQty(e.target.value)} placeholder="Ej. 12" /></div>
          <div className="field"><label htmlFor="lType">Tipo de pallet</label>
            <select id="lType" value={type} onChange={e => setType(e.target.value)}>
              {types.map(t => <option key={t} value={t}>{t}</option>)}
            </select></div>
        </div>
        <div className="field"><label htmlFor="lResp">Responsable</label>
          <input id="lResp" maxLength={60} value={resp} onChange={e => setResp(up(e.target.value))} placeholder="Quién registra" /></div>
        <div className="field"><label htmlFor="lNotes">Observaciones</label>
          <textarea id="lNotes" rows={2} value={notes} onChange={e => setNotes(up(e.target.value))} placeholder="Estado de los pallets, incidencias, etc." /></div>
      </div>
    </Modal>
  )
}

/* ---------- Formulario: devolución (total o parcial) ---------- */
function ReturnForm({ l, readOnly, onSave, onClose }: { l: PalletLoan; readOnly: boolean; onSave: (x: PalletLoan) => Promise<boolean>; onClose: () => void }) {
  const { session } = useAuth()
  const { toast, confirm } = useUI()
  const bal = balanceOf(l)
  const [qty, setQty] = useState(String(bal))
  const [date, setDate] = useState(todayISO())
  const [time, setTime] = useState(nowHM())
  const [by, setBy] = useState(userTag(session?.user.email || ''))
  const [notes, setNotes] = useState('')

  const save = async () => {
    const n = Number(qty)
    if (!Number.isInteger(n) || n < 1) { toast('Ingrese cuántos pallets se llevan.'); return false }
    if (n > bal) { toast(`Solo quedan ${bal} pallets por devolver en esta guía.`); return false }
    if (!date || date < l.date) { toast('La fecha de devolución no puede ser anterior al ingreso.'); return false }
    if (date > todayISO()) { toast('La fecha de devolución no puede ser futura.'); return false }
    const r: LoanReturn = { date, time, qty: n, by: up(by.trim()), notes: up(notes.trim()) }
    return onSave({ ...l, returns: [...l.returns, r] })
  }
  const undo = async (i: number) => {
    const r = l.returns[i]
    if (!await confirm(`¿Anular la devolución de ${r.qty} pallet(s) del ${dmy(r.date)}? Volverán a quedar pendientes.`, 'Anular')) return
    if (await onSave({ ...l, returns: l.returns.filter((_, j) => j !== i) })) onClose()
  }

  return (
    <Modal title={bal ? 'Devolver pallets' : 'Devoluciones de la guía'} sub={<>{l.provider} · guía <b>{l.guide}</b></>} onClose={onClose}
      buttons={bal && !readOnly ? [{ label: 'Cancelar' }, { label: 'Registrar devolución', cls: 'green', onClick: save }] : [{ label: 'Cerrar' }]}>
      <div className="form-body" style={{ padding: 0 }}>
        <div className="loan-sum">
          <div><span>Ingresaron</span><b>{l.qty}</b></div>
          <div><span>Devueltos</span><b className="ok">{returnedOf(l)}</b></div>
          <div><span>Por devolver</span><b className={bal ? 'due' : 'ok'}>{bal}</b></div>
        </div>
        {bal > 0 && !readOnly && <>
          <div className="form-2col">
            <div className="field"><label htmlFor="rQty">Pallets que se lleva *</label>
              <input id="rQty" type="number" inputMode="numeric" min={1} max={bal} step={1} autoFocus value={qty} onChange={e => setQty(e.target.value)} /></div>
            <div className="field"><label htmlFor="rBy">Entregado por</label>
              <input id="rBy" maxLength={60} value={by} onChange={e => setBy(up(e.target.value))} /></div>
          </div>
          <div className="form-2col">
            <div className="field"><label htmlFor="rDate">Fecha de devolución *</label>
              <input id="rDate" type="date" min={l.date} max={todayISO()} value={date} onChange={e => setDate(e.target.value)} /></div>
            <div className="field"><label htmlFor="rTime">Hora</label>
              <input id="rTime" type="time" value={time} onChange={e => setTime(e.target.value)} /></div>
          </div>
          <div className="field"><label htmlFor="rNotes">Observación</label>
            <input id="rNotes" maxLength={200} value={notes} onChange={e => setNotes(up(e.target.value))} placeholder="Placa, chofer, estado…" /></div>
          {Number(qty) > 0 && Number(qty) < bal && <p className="note" style={{ margin: 0 }}>Devolución parcial: quedarán <b>{bal - Number(qty)}</b> pallets pendientes en esta guía.</p>}
        </>}
        {l.returns.length > 0 && <div className="loan-hist">
          <div className="loan-hist-h">Historial de devoluciones</div>
          {l.returns.map((r, i) => (
            <div key={i} className="loan-hist-r">
              <span className="pal-chip">{r.qty}</span>
              <span><b>{dmy(r.date)}</b>{r.time ? ' · ' + r.time : ''}{r.by ? ' · ' + r.by : ''}{r.notes ? ' · ' + r.notes : ''}</span>
              {!readOnly && <button type="button" className="btn ghost sm" onClick={() => undo(i)} title="Anular esta devolución">Anular</button>}
            </div>))}
        </div>}
      </div>
    </Modal>
  )
}

/* ---------- Vista principal ---------- */
export function PalletsPendientesView() {
  const { readOnly } = useAuth()
  const { toast, confirm } = useUI()
  const [list, setList] = useState<PalletLoan[]>([])
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading')
  const [errMsg, setErrMsg] = useState('')
  const [form, setForm] = useState<{ l?: PalletLoan } | null>(null)
  const [ret, setRet] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [fProv, setFProv] = useState('')
  const [fEst, setFEst] = useState<EstadoF>('abiertos')
  const [fType, setFType] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const today = todayISO()

  const load = useCallback(() => {
    setState('loading')
    loadLoans().then(l => { setList(l); setState('ok') }, e => {
      if (e instanceof MissingTableError) setState('missing'); else { setErrMsg(e.message); setState('error') }
    })
  }, [])
  useEffect(load, [load])

  const persist = async (l: PalletLoan, msg: string) => {
    try {
      await saveLoan(l)
      setList(xs => xs.some(x => x.id === l.id) ? xs.map(x => (x.id === l.id ? l : x)) : [l, ...xs])
      toast(msg); return true
    } catch (e: any) { toast('No se pudo guardar: ' + e.message); return false }
  }
  const remove = async (l: PalletLoan) => {
    if (!await confirm(`¿Eliminar el registro de ${l.provider} con guía ${l.guide}? Esta acción no se puede deshacer.`, 'Eliminar')) return
    try { await deleteLoan(l.id); setList(xs => xs.filter(x => x.id !== l.id)); toast('Registro eliminado.') }
    catch (e: any) { toast('No se pudo eliminar: ' + e.message) }
  }
  const onImport = async (file?: File) => {
    if (!file) return
    try {
      const rows = await parseLoansFile(file)
      const seen = new Set(list.map(x => norm(x.provider) + '|' + norm(x.guide)))
      const nuevos = rows.filter(r => { const k = norm(r.provider) + '|' + norm(r.guide); if (seen.has(k)) return false; seen.add(k); return true })
      if (!rows.length) return toast('No se encontraron registros. Use el Excel del Control de Pallets (hoja Registros).')
      if (!nuevos.length) return toast('Todos los registros de ese archivo ya existen.')
      if (!await confirm(`Se importarán ${nuevos.length} registro(s)${rows.length > nuevos.length ? ` (${rows.length - nuevos.length} ya existían y se omiten)` : ''}. ¿Continuar?`, 'Importar')) return
      await saveLoans(nuevos); setList(xs => [...nuevos, ...xs]); toast(`${nuevos.length} registro(s) importados.`)
    } catch (e: any) { toast('No se pudo importar: ' + e.message) }
  }

  /* ---- indicadores ---- */
  const open = list.filter(l => balanceOf(l) > 0)
  const porDevolver = open.reduce((s, l) => s + balanceOf(l), 0)
  const byProv = useMemo(() => pendingByProvider(list), [list])
  const maxProv = Math.max(1, ...byProv.map(p => p.pallets))
  const month = today.slice(0, 7)
  const devMes = list.reduce((s, l) => s + l.returns.filter(r => r.date.startsWith(month)).reduce((a, r) => a + r.qty, 0), 0)
  const oldest = open.reduce<PalletLoan | null>((m, l) => (!m || ageOf(l) > ageOf(m) ? l : m), null)
  const vencidos = open.filter(l => ageOf(l) > 15).length
  const provOpts = useMemo(() => [...new Set(list.map(l => l.provider))].sort((a, b) => a.localeCompare(b)), [list])
  const typeOpts = useMemo(() => [...new Set(list.map(l => l.palletType).filter(Boolean))].sort(), [list])

  /* ---- filtros ---- */
  const nq = norm(q)
  const rows = list
    .filter(l => (!nq || norm(l.guide).includes(nq) || norm(l.provider).includes(nq)) && (!fProv || l.provider === fProv) && (!fType || l.palletType === fType))
    .filter(l => { const s = statusOf(l); return fEst === 'todos' || (fEst === 'abiertos' ? s !== 'devuelto' : s === fEst) })
    .sort((a, b) => (fEst === 'abiertos' ? ageOf(b) - ageOf(a) : 0) || (b.date + b.time).localeCompare(a.date + a.time))
  const rowsPend = rows.reduce((s, l) => s + balanceOf(l), 0)
  const current = ret ? list.find(l => l.id === ret) : undefined

  return (
    <>
      <div className="view-head"><span className="vh-ico"><Icon name="package" size={24} /></span><div><h1>Pallets pendientes</h1>
        <p>Pallets prestados por los proveedores: se registran al ingresar con su guía y se cierran cuando el proveedor se los lleva.</p></div>
        {state === 'ok' && <div className="no-print">
          {!readOnly && <><button className="btn primary" onClick={() => setForm({})}><Icon name="plus" size={15} />Registrar ingreso</button>{' '}</>}
          <button className="btn green" onClick={() => list.length ? notifyExport(exportLoans(list), toast) : toast('Todavía no hay registros para exportar.')}><Icon name="download" size={15} />Exportar Excel</button>{' '}
          {!readOnly && <><button className="btn ghost" onClick={() => fileRef.current?.click()} title="Importar el Excel del Control de Pallets anterior"><Icon name="upload" size={15} />Importar</button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={e => { onImport(e.target.files?.[0]); e.target.value = '' }} /></>}
        </div>}
      </div>

      {state === 'loading' && <div className="card"><div className="empty">Cargando registros…</div></div>}
      {state === 'error' && <div className="card"><div className="empty">No se pudieron cargar los registros: {errMsg}<br /><button className="btn ghost sm" onClick={load}>Reintentar</button></div></div>}
      {state === 'missing' && <div className="card"><div className="card-b loan-setup">
        <Icon name="database" size={28} />
        <div><b>Falta crear la tabla en Supabase.</b>
          <p>Abra Supabase → SQL Editor → New query, pegue el contenido del archivo <code>supabase/pallets_prestamo.sql</code> y pulse Run. Luego recargue esta página.</p>
          <button className="btn ghost sm" onClick={load}>Ya lo ejecuté, reintentar</button></div>
      </div></div>}

      {state === 'ok' && <>
        <div className="insights" style={{ marginBottom: 14 }}>
          <div className="insight-card loan-kpi due"><div className="l">Pallets por devolver</div>
            <div className="v">{porDevolver}</div><div className="s">en {open.length} guía{open.length === 1 ? '' : 's'} abiertas</div></div>
          <div className="insight-card"><div className="l">Proveedores con pendientes</div>
            <div className="v">{byProv.length}</div><div className="s">{byProv[0] ? `mayor saldo: ${byProv[0].provider} (${byProv[0].pallets})` : 'ninguno debe pallets'}</div></div>
          <div className="insight-card"><div className="l">Más antiguo sin devolver</div>
            <div className="v" style={{ color: oldest ? `var(--${ageTone(ageOf(oldest)) === 'r' ? 'red' : ageTone(ageOf(oldest)) === 'o' ? 'orange' : 'green'})` : undefined }}>{oldest ? ageOf(oldest) + ' días' : '—'}</div>
            <div className="s">{oldest ? `${oldest.provider} · guía ${oldest.guide}` : 'sin pendientes'}{vencidos ? ` · ${vencidos} con más de 15 días` : ''}</div></div>
          <div className="insight-card"><div className="l">Devueltos este mes</div>
            <div className="v" style={{ color: 'var(--green)' }}>{devMes}</div><div className="s">pallets que los proveedores se llevaron</div></div>
        </div>

        <div className="loan-grid">
          {/* Saldo por proveedor */}
          <div className="card">
            <div className="card-h"><h3><Icon name="truck" size={16} />Pendientes por proveedor</h3><span className="hint">clic para filtrar</span></div>
            {byProv.length ? <div className="loan-board">
              {byProv.map(p => (
                <button key={p.provider} type="button" className={'loan-board-r' + (fProv === p.provider ? ' on' : '')}
                  onClick={() => { setFProv(f => (f === p.provider ? '' : p.provider)); setFEst('abiertos') }}>
                  <span className="n">{p.provider}<small>{p.guias} guía{p.guias === 1 ? '' : 's'} · {p.oldest} días</small></span>
                  <span className="bar"><i style={{ width: (p.pallets / maxProv) * 100 + '%' }} /></span>
                  <span className="pal-chip">{p.pallets}</span>
                </button>))}
            </div> : <div className="empty">No hay pallets pendientes por devolver. 🎉</div>}
          </div>

          {/* Cómo funciona */}
          <div className="card"><div className="card-h"><h3><Icon name="info" size={16} />Cómo funciona</h3></div>
            <div className="card-b loan-how">
              <p><span className="loan-step">1</span>Cuando el proveedor deja pallets, pulse <b>Registrar ingreso</b> con su <b>guía</b>. Queda <span className="loan-tag pendiente">PENDIENTE</span>.</p>
              <p><span className="loan-step">2</span>Cuando se los lleva, pulse <b>Devolver</b> en la fila. Puede devolver <b>todo o una parte</b>; si es parcial queda <span className="loan-tag parcial">PARCIAL</span>.</p>
              <p><span className="loan-step">3</span>Al llevarse todo, la guía se cierra como <span className="loan-tag devuelto">DEVUELTO</span>.</p>
              <p className="loan-legend">Antigüedad: <span className="age g">hasta 7 días</span> <span className="age o">8–15 días</span> <span className="age r">más de 15</span></p>
            </div></div>
        </div>

        <div className="toolbar" style={{ marginTop: 14 }}>
          <label className="search grow"><Icon name="search" size={15} /><input placeholder="Buscar por guía o proveedor…" value={q} onChange={e => setQ(e.target.value)} /></label>
          <select value={fProv} onChange={e => setFProv(e.target.value)} aria-label="Proveedor">
            <option value="">Todos los proveedores</option>{provOpts.map(p => <option key={p} value={p}>{p}</option>)}</select>
          <select value={fType} onChange={e => setFType(e.target.value)} aria-label="Tipo de pallet">
            <option value="">Todos los tipos</option>{typeOpts.map(t => <option key={t} value={t}>{t}</option>)}</select>
          <div className="seg" role="group">{ESTADOS.map(([k, l]) => <button key={k} className={fEst === k ? 'on' : ''} onClick={() => setFEst(k)}>{l}</button>)}</div>
        </div>

        <div className="card"><div className="tblwrap"><table className="t loan-t">
          <thead><tr>
            <th>Ingreso</th><th>Guía</th><th>Proveedor</th><th>Tipo</th><th className="r">Cant.</th><th className="r">Devueltos</th>
            <th className="r">Saldo</th><th className="c">Días</th><th>Responsable</th><th className="c">Estado</th><th>Últ. devolución</th><th></th>
          </tr></thead>
          <tbody>
            {rows.length ? rows.map(l => {
              const st = statusOf(l), bal = balanceOf(l), age = ageOf(l, today)
              return (
                <tr key={l.id} className={'loan-' + st}>
                  <td className="nowrap">{dmy(l.date)}{l.time && <small className="muted"> {l.time}</small>}</td>
                  <td><span className="loan-guide">{l.guide}</span></td>
                  <td className="prov" title={l.notes || undefined}>{l.provider}{l.notes && <Icon name="info" size={12} className="loan-note-ico" />}</td>
                  <td>{l.palletType || '—'}</td>
                  <td className="r">{l.qty}</td>
                  <td className="r">{returnedOf(l) || '—'}</td>
                  <td className="r">{bal ? <span className="pal-chip">{bal}</span> : <span className="muted">0</span>}</td>
                  <td className="c"><span className={'age ' + (st === 'devuelto' ? 's' : ageTone(age))}>{age}</span></td>
                  <td>{l.responsible || '—'}</td>
                  <td className="c"><span className={'loan-tag ' + st}>{LOAN_ST[st]}</span></td>
                  <td className="nowrap">{l.returns.length ? fmtShort(lastReturnDate(l)) : '—'}</td>
                  <td><div className="loan-actions">
                    {bal > 0 && !readOnly
                      ? <button className="btn green sm" onClick={() => setRet(l.id)}>Devolver</button>
                      : l.returns.length > 0 && <button className="btn ghost sm" onClick={() => setRet(l.id)}>Ver</button>}
                    {!readOnly && <>
                      <button className="icon-btn" title="Editar" aria-label="Editar" onClick={() => setForm({ l })}><Icon name="edit" size={15} /></button>
                      <button className="icon-btn del" title="Eliminar" aria-label="Eliminar" onClick={() => remove(l)}><Icon name="trash" size={15} /></button>
                    </>}
                  </div></td>
                </tr>)
            }) : <tr><td colSpan={12} className="empty">{list.length ? 'Ningún registro coincide con los filtros.' : 'Todavía no hay registros. Pulse "Registrar ingreso" para empezar.'}</td></tr>}
          </tbody>
          {rows.length > 0 && <tfoot><tr><td colSpan={6}>{rows.length} registro(s)</td><td className="r"><span className="pal-chip">{rowsPend}</span></td><td colSpan={5}>pallets por devolver en la lista</td></tr></tfoot>}
        </table></div></div>
      </>}

      {form && <LoanForm l={form.l} list={list} onClose={() => setForm(null)}
        onSave={x => persist(x, form.l ? 'Registro actualizado.' : 'Ingreso registrado como PENDIENTE.')} />}
      {current && <ReturnForm l={current} readOnly={readOnly} onClose={() => setRet(null)}
        onSave={x => persist(x, balanceOf(x) ? `Devolución registrada. Quedan ${balanceOf(x)} pallets pendientes.` : 'Guía cerrada: todos los pallets devueltos.')} />}
    </>
  )
}
