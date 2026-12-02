import { useMemo, useState } from 'react'
import { DAYS_FULL, ST } from '../constants'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { useUI } from '../context/UIContext'
import { catOf, countsPallets, palletCategories, palletDays, SIN_CATEGORIA } from '../logic/pallets'
import { exportPallets, notifyExport } from '../services/exportExcel'
import type { Appointment, Walkin } from '../types'
import { fmtLong, fmtShort, hh, todayISO } from '../utils/date'
import { norm } from '../utils/format'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'

const fmtN = (n: number) => n.toLocaleString('es-PE')

type Target = { kind: 'appt'; a: Appointment } | { kind: 'walk'; w: Walkin }

/** Confirmar la cantidad de pallets: es lo único que se puede cambiar desde este módulo. */
function PalletEdit({ t, onClose }: { t: Target; onClose: () => void }) {
  const { saveAppointment, saveWalkin } = useApp()
  const { toast } = useUI()
  const cur = t.kind === 'appt' ? t.a.pallets : t.w.pallets
  const [val, setVal] = useState(cur ? String(cur) : '')
  const provider = t.kind === 'appt' ? t.a.provider : t.w.provider
  const date = t.kind === 'appt' ? t.a.date : t.w.date

  const save = () => {
    const n = val.trim() === '' ? 0 : Number(val)
    if (!Number.isInteger(n) || n < 0 || n > 999) { toast('La cantidad debe ser un número entero entre 0 y 999.'); return false }
    if (t.kind === 'appt') saveAppointment({ ...t.a, pallets: n }); else saveWalkin({ ...t.w, pallets: n })
    toast(`Pallets de ${provider}: ${n}.`)
  }

  return (
    <Modal title="Confirmar pallets" sub="Solo se puede ajustar la cantidad aproximada de pallets." onClose={onClose}
      buttons={[{ label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: save }]}>
      <div className="form-body" style={{ padding: 0 }}>
        <div className="pal-edit-info">
          <b>{provider}</b>
          <span>{fmtLong(date)} · {t.kind === 'appt' ? `${hh(t.a.hour)} · ${ST[t.a.status]}` : `llegó ${t.w.arrival}`}</span>
          {t.kind === 'appt'
            ? (t.a.category?.trim() ? <span className="cat-chip">{catOf(t.a)}</span> : <span className="cat-chip none">{SIN_CATEGORIA}</span>)
            : <span className="walk-chip">SIN CITA</span>}
        </div>
        <div className="field"><label htmlFor="peQty">Cantidad de pallets aprox.</label>
          <input id="peQty" className="pal-edit-input" type="number" inputMode="numeric" min={0} max={999} step={1} autoFocus
            value={val} onChange={e => setVal(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { if (save() !== false) onClose() } }} placeholder="0" /></div>
      </div>
    </Modal>
  )
}

export function PalletsView() {
  const { data, week } = useApp()
  const { toast } = useUI()
  const { readOnly } = useAuth()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [edit, setEdit] = useState<Target | null>(null)
  const today = todayISO()

  const nq = norm(q)
  const days = useMemo(() => palletDays(data, week,
    a => (!nq || norm(a.provider).includes(nq)) && (!cat || catOf(a) === cat),
    w => (!nq || norm(w.provider).includes(nq)) && (!cat || catOf(w) === cat)), [data, week, nq, cat])
  const allCats = useMemo(() => {
    const s = new Set(palletDays(data, week).flatMap(d => [...d.items.map(catOf), ...d.walks.map(catOf)]))
    return [...s].sort((a, b) => a === SIN_CATEGORIA ? 1 : b === SIN_CATEGORIA ? -1 : a.localeCompare(b))
  }, [data, week])
  const cats = palletCategories(days)

  const conCita = days.reduce((s, d) => s + d.total, 0)
  const sinCita = days.reduce((s, d) => s + d.walkTotal, 0)
  const total = conCita + sinCita
  const activos = days.filter(d => d.items.some(countsPallets) || d.walks.length)
  const prom = activos.length ? Math.round(total / activos.length) : 0
  const pico = days.reduce((m, d) => (d.grand > m.grand ? d : m), days[0])
  const maxDay = Math.max(1, ...days.map(d => d.grand))
  const sinDato = days.reduce((s, d) => s + d.sinDato, 0)
  const nCitas = days.reduce((s, d) => s + d.items.filter(countsPallets).length, 0)
  const nWalks = days.reduce((s, d) => s + d.walks.length, 0)
  /** Los días anteriores a hoy quedan cerrados: ya no se edita su cantidad. */
  const canEdit = (date: string) => !readOnly && date >= today
  const open = (t: Target) => { if (canEdit(t.kind === 'appt' ? t.a.date : t.w.date)) setEdit(t) }

  return (
    <>
      <div className="view-head"><span className="vh-ico"><Icon name="layers" size={24} /></span><div><h1>Pallets aproximados</h1>
        <p>Pallets estimados que llegan cada día: los programados en la Agenda (con cita) y los ingresos sin cita de la Bitácora.</p></div>
        {!readOnly && <div className="no-print">
          <button className="btn green" onClick={() => notifyExport(exportPallets(data, week), toast)}><Icon name="download" size={15} />Exportar a Excel</button>
        </div>}
      </div>

      <div className="insights" style={{ marginBottom: 14 }}>
        <div className="insight-card"><div className="l">Total de la semana</div>
          <div className="v" style={{ color: 'var(--green)' }}>{fmtN(total)} <small className="pal-unit">pallets</small></div>
          <div className="s">{fmtN(conCita)} con cita ({nCitas}) · {fmtN(sinCita)} sin cita ({nWalks})</div></div>
        <div className="insight-card"><div className="l">Promedio por día</div>
          <div className="v">{fmtN(prom)} <small className="pal-unit">pallets</small></div>
          <div className="s">sobre {activos.length} día{activos.length === 1 ? '' : 's'} con movimiento</div></div>
        <div className="insight-card"><div className="l">Día con más carga</div>
          <div className="v" style={{ color: 'var(--orange)' }}>{pico.grand ? DAYS_FULL[days.indexOf(pico)] : '—'}</div>
          <div className="s">{pico.grand ? `${fmtN(pico.grand)} pallets · ${fmtShort(pico.date)}` : 'sin pallets registrados'}</div></div>
        <div className="insight-card"><div className="l">Pallets sin cita</div>
          <div className="v" style={{ color: sinCita ? '#ff8080' : undefined }}>{fmtN(sinCita)}</div>
          <div className="s">{nWalks ? `${nWalks} ingreso${nWalks === 1 ? '' : 's'} no programado${nWalks === 1 ? '' : 's'}` : 'ningún ingreso sin cita'}{sinDato ? ` · ${sinDato} cita(s) sin cantidad` : ''}</div></div>
      </div>

      <div className="toolbar">
        <label className="search grow"><Icon name="search" size={15} /><input placeholder="Buscar proveedor…" value={q} onChange={e => setQ(e.target.value)} /></label>
        <select value={cat} onChange={e => setCat(e.target.value)} aria-label="Filtrar por categoría">
          <option value="">Todas las categorías</option>
          {allCats.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      {/* Totales por día */}
      <div className="card pal-strip">
        {days.map((d, i) => (
          <div key={d.date} className={'pal-strip-d' + (d.date === today ? ' today' : '')}>
            <div className="pal-strip-h">{DAYS_FULL[i]} <span>{fmtShort(d.date)}</span></div>
            <div className="pal-strip-bar">
              <i className="walk" style={{ height: `${(d.walkTotal / maxDay) * 100}%` }} />
              <i style={{ height: `${(d.total / maxDay) * 100}%` }} />
            </div>
            <div className="pal-strip-v">{fmtN(d.grand)}</div>
            <div className="pal-strip-s">{d.walkTotal ? <>{fmtN(d.total)} c/c · <em>{fmtN(d.walkTotal)} s/c</em></> : 'pallets'}</div>
          </div>))}
      </div>
      <div className="pal-legend"><span><i className="cc" />Con cita</span><span><i className="sc" />Sin cita</span></div>

      {/* Detalle por día */}
      <div className="pal-days">
        {days.map((d, i) => (
          <div key={d.date} className={'card pal-day' + (d.date === today ? ' today' : '') + (d.date < today ? ' past' : '')}>
            <div className="pal-day-h">
              <div><b>{DAYS_FULL[i]}</b><span>{fmtShort(d.date)}{d.date < today && <em className="pal-closed"><Icon name="lock" size={11} />cerrado</em>}</span></div>
              <div className="pal-day-tot"><b>{fmtN(d.grand)}</b><span>{d.walkTotal ? `${fmtN(d.total)} con cita · ${fmtN(d.walkTotal)} sin cita` : 'pallets aprox.'}</span></div>
            </div>
            <div className="tblwrap"><table className="t pal-t">
              <thead><tr><th>Hora</th><th>Proveedor</th><th>Categoría</th><th className="r">Pallets</th></tr></thead>
              <tbody>
                {d.items.length ? d.items.map(a => (
                  <tr key={a.id} className={(canEdit(d.date) ? 'click' : '') + (countsPallets(a) ? '' : ' pal-absent') + (a.pallets || a.category?.trim() ? ' pal-has' : '')}
                    title={`${a.provider} · ${ST[a.status]}${countsPallets(a) ? '' : ' (no suma al total)'}${canEdit(d.date) ? ' · clic para ajustar pallets' : d.date < today ? ' · día cerrado' : ''}`}
                    onClick={() => open({ kind: 'appt', a })}>
                    <td className="pal-hr">{hh(a.hour)}</td>
                    <td className="prov">{a.provider}</td>
                    <td>{a.category?.trim() ? <span className="cat-chip">{catOf(a)}</span> : <span className="cat-chip none">{SIN_CATEGORIA}</span>}</td>
                    <td className="r">{a.pallets ? <span className="pal-chip">{fmtN(a.pallets)}</span> : <span className="muted">—</span>}</td>
                  </tr>))
                  : <tr><td colSpan={4} className="empty pal-empty">Sin citas programadas.</td></tr>}
              </tbody>
              {d.items.length > 0 && <tbody><tr className="pal-sub"><td colSpan={3}>Con cita · {d.items.filter(countsPallets).length} citas</td><td className="r">{fmtN(d.total)}</td></tr></tbody>}
              {d.walks.length > 0 && <tbody className="pal-walks">
                <tr className="pal-walk-h"><td colSpan={4}><span className="walk-chip">SIN CITA</span> ingresos no programados</td></tr>
                {d.walks.map(w => (
                  <tr key={w.id} className={canEdit(d.date) ? 'click' : ''} title={`${w.provider} · sin cita · llegó ${w.arrival}${canEdit(d.date) ? ' · clic para ajustar pallets' : d.date < today ? ' · día cerrado' : ''}`}
                    onClick={() => open({ kind: 'walk', w })}>
                    <td className="pal-hr">{w.arrival || '—'}</td>
                    <td className="prov">{w.provider}</td>
                    <td>{w.category?.trim() ? <span className="cat-chip">{catOf(w)}</span> : <span className="cat-chip none">{SIN_CATEGORIA}</span>}</td>
                    <td className="r">{w.pallets ? <span className="pal-chip walk">{fmtN(w.pallets)}</span> : <span className="muted">—</span>}</td>
                  </tr>))}
                <tr className="pal-sub walk"><td colSpan={3}>Sin cita · {d.walks.length} ingreso{d.walks.length === 1 ? '' : 's'}</td><td className="r">{fmtN(d.walkTotal)}</td></tr>
              </tbody>}
              {(d.items.length > 0 || d.walks.length > 0) && <tfoot><tr><td colSpan={3}>Total del día</td><td className="r">{fmtN(d.grand)}</td></tr></tfoot>}
            </table></div>
          </div>))}
      </div>

      {/* Por categoría */}
      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-h"><h3><Icon name="pie" size={16} />Pallets por categoría</h3><span className="hint">semana {fmtShort(week)} – {fmtShort(days[5].date)}</span></div>
        <div className="tblwrap"><table className="t">
          <thead><tr><th>Categoría</th><th className="r">Con cita</th><th className="r">Sin cita</th><th className="r">Total pallets</th><th style={{ width: '34%' }}>Participación</th></tr></thead>
          <tbody>
            {cats.length ? cats.map(c => {
              const p = total ? Math.round((c.pallets / total) * 100) : 0
              return (
                <tr key={c.name}>
                  <td><span className={'cat-chip' + (c.name === SIN_CATEGORIA ? ' none' : '')}>{c.name}</span></td>
                  <td className="r">{c.citas ? <>{fmtN(c.palletsCita)} <small className="muted">({c.citas})</small></> : <span className="muted">—</span>}</td>
                  <td className="r">{c.walks ? <span className="pal-walk-n">{fmtN(c.palletsWalk)} <small>({c.walks})</small></span> : <span className="muted">—</span>}</td>
                  <td className="r">{c.pallets ? <span className="pal-chip">{fmtN(c.pallets)}</span> : <span className="muted">0</span>}</td>
                  <td><div className="pal-share"><i style={{ width: p + '%' }} /><span>{p}%</span></div></td>
                </tr>)
            }) : <tr><td colSpan={5} className="empty">No hay movimiento en esta semana.</td></tr>}
          </tbody>
        </table></div>
      </div>
      <p className="note" style={{ marginTop: 10 }}>Las cantidades son aproximadas. Las citas se programan en la Agenda y los ingresos sin cita se registran en la Bitácora. Las citas "No llegó" se muestran tachadas y no suman. Haga clic en una fila para confirmar o ajustar la cantidad de pallets; los días anteriores a hoy quedan cerrados y ya no se pueden editar.</p>

      {edit && <PalletEdit t={edit} onClose={() => setEdit(null)} />}
    </>
  )
}
