import { useMemo, useState } from 'react'
import { DAYS_FULL, ST } from '../constants'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { useUI } from '../context/UIContext'
import { catOf, countsPallets, palletCategories, palletDays, SIN_CATEGORIA } from '../logic/pallets'
import { exportPallets, notifyExport } from '../services/exportExcel'
import { fmtShort, hh, todayISO } from '../utils/date'
import { norm } from '../utils/format'
import { Icon } from '../components/Icon'

const fmtN = (n: number) => n.toLocaleString('es-PE')

export function PalletsView() {
  const { data, week } = useApp()
  const { openDialog, toast } = useUI()
  const { readOnly } = useAuth()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const today = todayISO()

  const nq = norm(q)
  const days = useMemo(() => palletDays(data, week, a =>
    (!nq || norm(a.provider).includes(nq)) && (!cat || catOf(a) === cat)), [data, week, nq, cat])
  const allCats = useMemo(() => {
    const s = new Set(palletDays(data, week).flatMap(d => d.items.map(catOf)))
    return [...s].sort((a, b) => a === SIN_CATEGORIA ? 1 : b === SIN_CATEGORIA ? -1 : a.localeCompare(b))
  }, [data, week])
  const cats = palletCategories(days)

  const total = days.reduce((s, d) => s + d.total, 0)
  const conCitas = days.filter(d => d.items.some(countsPallets))
  const prom = conCitas.length ? Math.round(total / conCitas.length) : 0
  const pico = days.reduce((m, d) => (d.total > m.total ? d : m), days[0])
  const maxDay = Math.max(1, ...days.map(d => d.total))
  const sinDato = days.reduce((s, d) => s + d.sinDato, 0)
  const nCitas = days.reduce((s, d) => s + d.items.filter(countsPallets).length, 0)

  return (
    <>
      <div className="view-head"><span className="vh-ico"><Icon name="layers" size={24} /></span><div><h1>Pallets aproximados</h1>
        <p>Pallets estimados que llegarán cada día según lo programado en la Agenda, con su proveedor y categoría.</p></div>
        {!readOnly && <div className="no-print">
          <button className="btn green" onClick={() => notifyExport(exportPallets(data, week), toast)}><Icon name="download" size={15} />Exportar a Excel</button>
        </div>}
      </div>

      <div className="insights" style={{ marginBottom: 14 }}>
        <div className="insight-card"><div className="l">Total de la semana</div>
          <div className="v" style={{ color: 'var(--green)' }}>{fmtN(total)} <small className="pal-unit">pallets</small></div>
          <div className="s">{nCitas} citas programadas</div></div>
        <div className="insight-card"><div className="l">Promedio por día</div>
          <div className="v">{fmtN(prom)} <small className="pal-unit">pallets</small></div>
          <div className="s">sobre {conCitas.length} día{conCitas.length === 1 ? '' : 's'} con citas</div></div>
        <div className="insight-card"><div className="l">Día con más carga</div>
          <div className="v" style={{ color: 'var(--orange)' }}>{pico.total ? DAYS_FULL[days.indexOf(pico)] : '—'}</div>
          <div className="s">{pico.total ? `${fmtN(pico.total)} pallets · ${fmtShort(pico.date)}` : 'sin pallets registrados'}</div></div>
        <div className="insight-card"><div className="l">Citas sin cantidad</div>
          <div className="v" style={{ color: sinDato ? 'var(--red)' : undefined }}>{sinDato}</div>
          <div className="s">{sinDato ? 'edítelas en la Agenda para completar' : 'todas tienen pallets'}</div></div>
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
            <div className="pal-strip-bar"><i style={{ height: `${(d.total / maxDay) * 100}%` }} /></div>
            <div className="pal-strip-v">{fmtN(d.total)}</div>
            <div className="pal-strip-s">pallets</div>
          </div>))}
      </div>

      {/* Detalle por día */}
      <div className="pal-days">
        {days.map((d, i) => (
          <div key={d.date} className={'card pal-day' + (d.date === today ? ' today' : '')}>
            <div className="pal-day-h">
              <div><b>{DAYS_FULL[i]}</b><span>{fmtShort(d.date)}</span></div>
              <div className="pal-day-tot"><b>{fmtN(d.total)}</b><span>pallets aprox.</span></div>
            </div>
            <div className="tblwrap"><table className="t pal-t">
              <thead><tr><th>Hora</th><th>Proveedor</th><th>Categoría</th><th className="r">Pallets</th></tr></thead>
              <tbody>
                {d.items.length ? d.items.map(a => (
                  <tr key={a.id} className={'click' + (countsPallets(a) ? '' : ' pal-absent') + (a.pallets || a.category?.trim() ? ' pal-has' : '')}
                    title={`${a.provider} · ${ST[a.status]}${countsPallets(a) ? '' : ' (no suma al total)'}`}
                    onClick={() => openDialog({ kind: 'appt-actions', id: a.id })}>
                    <td className="pal-hr">{hh(a.hour)}</td>
                    <td className="prov">{a.provider}</td>
                    <td>{a.category?.trim() ? <span className="cat-chip">{catOf(a)}</span> : <span className="cat-chip none">{SIN_CATEGORIA}</span>}</td>
                    <td className="r">{a.pallets ? <span className="pal-chip">{fmtN(a.pallets)}</span> : <span className="muted">—</span>}</td>
                  </tr>))
                  : <tr><td colSpan={4} className="empty">Sin citas programadas.</td></tr>}
              </tbody>
              {d.items.length > 0 && <tfoot><tr><td colSpan={3}>Total del día · {d.items.filter(countsPallets).length} citas</td><td className="r">{fmtN(d.total)}</td></tr></tfoot>}
            </table></div>
          </div>))}
      </div>

      {/* Por categoría */}
      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-h"><h3><Icon name="pie" size={16} />Pallets por categoría</h3><span className="hint">semana {fmtShort(week)} – {fmtShort(days[5].date)}</span></div>
        <div className="tblwrap"><table className="t">
          <thead><tr><th>Categoría</th><th className="r">Citas</th><th className="r">Pallets</th><th style={{ width: '40%' }}>Participación</th></tr></thead>
          <tbody>
            {cats.length ? cats.map(c => {
              const p = total ? Math.round((c.pallets / total) * 100) : 0
              return (
                <tr key={c.name}>
                  <td><span className={"cat-chip" + (c.name === SIN_CATEGORIA ? " none" : "")}>{c.name}</span></td><td className="r">{c.citas}</td><td className="r">{c.pallets ? <span className="pal-chip">{fmtN(c.pallets)}</span> : <span className="muted">0</span>}</td>
                  <td><div className="pal-share"><i style={{ width: p + '%' }} /><span>{p}%</span></div></td>
                </tr>)
            }) : <tr><td colSpan={4} className="empty">No hay citas en esta semana.</td></tr>}
          </tbody>
        </table></div>
      </div>
      <p className="note" style={{ marginTop: 10 }}>Las cantidades son aproximadas y se ingresan al programar la cita en la Agenda. Las citas marcadas como "No llegó" se muestran tachadas y no suman al total. Haga clic en una fila para ver o editar la cita.</p>
    </>
  )
}
