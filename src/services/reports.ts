/** Reportes de cada módulo (se descargan en Excel o PDF con services/report.ts). */
import { DAYS, DAYS_FULL, DAYS_SHORT, HOURS, ST } from '../constants'
import { analyze } from '../logic/analysis'
import { bitColumns, bitRows } from '../logic/bitacora'
import { HistEvent, stLabel } from '../logic/history'
import {
  calc, capacityDay, inWeekF, level, providerStats, scopeFilter, scopeLabel, Scope, Tone as ITone,
} from '../logic/indicators'
import { buildReport, plain } from '../logic/interpretation'
import { catOf, countsPallets, palletCategories, palletDays } from '../logic/pallets'
import { weeksSeries } from '../logic/summary'
import type { AppData, Config, Status } from '../types'
import { addDays, dow, fmtLong, fmtShort, hh, todayISO, weekEnd } from '../utils/date'
import { fmtP, pct } from '../utils/format'
import {
  ageOf, balanceOf, lastReturnDate, LOAN_ST, PalletLoan, pendingByProvider, returnedOf, statusOf,
} from './palletLoans'
import type { Block, Cell, Report, Section, Tone } from './report'
import { groupBy, inconsistent, Rejection } from './rejections'

/* ---------- ayudas ---------- */
const dmy = (iso: string) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }
const weekLabel = (w: string) => `Semana del ${fmtLong(w)} al ${fmtLong(weekEnd(w))}`
const ST_TONE: Record<Status, Tone> = { ontime: 'green', late: 'orange', absent: 'red', pending: 'blue' }
const T: Record<ITone | 's', Tone> = { g: 'green', o: 'orange', r: 'red', n: 'gray', s: 'gray' }
/** Tonos de una columna: el resto de celdas sin color. */
const colTones = (n: number, col: number, f: (i: number) => Tone | undefined, len: number) =>
  Array.from({ length: len }, (_, i) => { const row: (Tone | undefined)[] = Array(n).fill(undefined); row[col] = f(i); return row })
const tableT = (b: Omit<Extract<Block, { type: 'table' }>, 'type'>): Block => ({ type: 'table', ...b })
const C = (header: string, width?: number, align?: 'left' | 'center' | 'right') => ({ header, width, align })

/* ======================= PANEL EJECUTIVO ======================= */
export function reportExec(data: AppData, cfg: Config, week: string): Report {
  const r = calc(data, inWeekF(week))
  const st = (v: number | null, g: number, o: number, inv?: boolean): [string, Tone] => v == null ? ['SIN DATOS', 'gray']
    : (inv ? v <= g : v >= g) ? ['ÓPTIMO', 'green'] : (inv ? v <= o : v >= o) ? ['ACEPTABLE', 'orange'] : ['CRÍTICO', 'red']
  const ind: [string, string, string, [string, Tone], string][] = [
    ['Cumplimiento general', fmtP(r.cumpGen), '≥ ' + cfg.metaCump + '%', st(r.cumpGen, cfg.metaCump, 60), 'A tiempo ÷ (programadas + sin cita)'],
    ['Puntualidad', fmtP(r.punt), '≥ ' + cfg.metaPunt + '%', st(r.punt, cfg.metaPunt, 60), 'A tiempo ÷ llegaron con cita'],
    ['Cumplimiento de cita', fmtP(r.cumpCita), '≥ ' + cfg.metaCump + '%', st(r.cumpCita, cfg.metaCump, 60), 'Con cita ÷ total recibidos'],
    ['Improvisación', fmtP(r.impr), '≤ ' + cfg.maxImpr + '%', st(r.impr, cfg.maxImpr, 30, true), 'Sin cita ÷ esperados'],
    ['Inasistencia', fmtP(r.inas), '≤ ' + cfg.maxAbs + '%', st(r.inas, cfg.maxAbs, 10, true), 'No llegaron ÷ programadas'],
    ['Retraso promedio', r.delayProm + ' min', '≤ ' + cfg.maxDelay + ' min', r.late ? st(r.delayProm, cfg.maxDelay, 30, true) : ['SIN DATOS', 'gray'], 'Minutos de tardanza promedio'],
  ]
  const ser = weeksSeries(data, week, 8)
  const rep = buildReport(data, cfg, week)
  const TL = { g: 'CUMPLE', o: 'OBSERVACIÓN', r: 'CRÍTICO', n: 'SIN DATOS' }
  const sub = weekLabel(week)
  return {
    file: `Reporte_Ejecutivo_${week}`, title: 'Reporte ejecutivo', subtitle: sub,
    sections: [
      { name: 'Resumen', title: 'Reporte ejecutivo', subtitle: sub, blocks: [
        { type: 'kpis', items: [
          { label: 'Cumplimiento general', value: fmtP(r.cumpGen), note: 'meta ≥ ' + cfg.metaCump + '%', tone: ind[0][3][1] },
          { label: 'Puntualidad', value: fmtP(r.punt), note: 'meta ≥ ' + cfg.metaPunt + '%', tone: ind[1][3][1] },
          { label: 'Citas programadas', value: r.programadas, note: `${r.ontime} a tiempo · ${r.late} tarde`, tone: 'blue' },
          { label: 'Sin cita', value: r.sc, note: 'ingresos no programados', tone: r.sc ? 'red' : 'gray' },
          { label: 'No llegaron', value: r.absent, note: 'inasistencias', tone: r.absent ? 'red' : 'gray' },
          { label: 'Total recibidos', value: r.atendidos, note: `de ${r.esperados} esperados`, tone: 'purple' },
        ] },
        tableT({ title: 'Indicadores', cols: [C('Indicador', 28), C('Valor', 12, 'center'), C('Meta', 12, 'center'), C('Estado', 14, 'center'), C('Descripción', 40)],
          rows: ind.map(([n, v, m, [s], d]) => [n, v, m, s, d]), tones: colTones(5, 3, i => ind[i][3][1], ind.length) }),
        tableT({ title: 'Volumen de la semana', cols: [C('Concepto', 28), C('Cantidad', 12, 'right')], rows: [
          ['Citas programadas', r.programadas], ['A tiempo', r.ontime], ['Tarde', r.late], ['No llegó', r.absent],
          ['Pendientes', r.pending], ['Sin cita', r.sc], ['Total esperado', r.esperados]], total: ['Total recibidos', r.atendidos] }),
      ] },
      diasSection(data, week),
      provSection(data, cfg, inWeekF(week), 'Proveedores de la semana', sub),
      { name: 'Tendencia 8 semanas', title: 'Tendencia de las últimas 8 semanas', subtitle: sub, blocks: [
        tableT({ cols: [C('Desde', 12, 'center'), C('Hasta', 12, 'center'), C('Programadas', 13, 'right'), C('A tiempo', 11, 'right'), C('Sin cita', 10, 'right'), C('Cumpl. general', 15, 'center'), C('Estado', 14, 'center')],
          rows: ser.map(s => [dmy(s.w), dmy(weekEnd(s.w)), s.r.programadas, s.r.ontime, s.r.sc, fmtP(s.r.cumpGen), st(s.r.cumpGen, cfg.metaCump, 60)[0]]),
          tones: colTones(7, 6, i => st(ser[i].r.cumpGen, cfg.metaCump, 60)[1], ser.length) }),
      ] },
      { name: 'Interpretación', title: 'Interpretación estadística', subtitle: rep.period, blocks: [
        { type: 'text', title: 'Conclusión general: ' + rep.verdict.label, lines: [plain(rep.verdict.text)] },
        tableT({ title: '1. Indicadores clave', cols: [C('Indicador', 22), C('Resultado', 11, 'center'), C('IC 95%', 14, 'center'), C('Meta', 10, 'center'), C('Estado', 13, 'center'), C('Var. sem. ant.', 13, 'center'), C('Histórico', 13, 'center'), C('Lectura', 50)],
          rows: rep.kpis.map(k => [k.name, k.value, k.ci, k.meta, TL[k.tone], k.delta, k.hist, k.reading]),
          tones: colTones(8, 4, i => T[rep.kpis[i].tone], rep.kpis.length) }),
        ...rep.sections.map((s): Block => ({ type: 'text', title: s.title, lines: s.paras.map(plain) })),
        { type: 'text', title: '3. Conclusiones y recomendaciones', lines: rep.recs.map((t, i) => `${i + 1}. ${plain(t)}`) },
        tableT({ title: 'Interpretación por día', cols: [C('Día', 11), C('Fecha', 11, 'center'), C('Citas', 8, 'right'), C('Sin cita', 9, 'right'), C('Recibidos', 10, 'right'), C('Cumplim.', 10, 'center'), C('Puntual.', 10, 'center'), C('Inasist.', 10, 'center'), C('Interpretación', 60)],
          rows: rep.days.map(d => [d.label, dmy(d.date), d.prog, d.sc, d.recib, fmtP(d.cump), fmtP(d.punt), fmtP(d.inas), plain(d.text)]) }),
        { type: 'text', title: 'Nota metodológica', lines: [plain(rep.dayNote), ...rep.method] },
      ] },
    ],
  }
}

function diasSection(data: AppData, week: string): Section {
  const rows = DAYS.map((d, i) => { const date = addDays(week, i), x = calc(data, dd => dd === date); return { d, date, x } })
  const t = calc(data, inWeekF(week))
  return { name: 'Cumplimiento por día', title: 'Cumplimiento por día', subtitle: weekLabel(week), blocks: [
    tableT({ cols: [C('Día', 12), C('Fecha', 12, 'center'), C('Programadas', 12, 'right'), C('A tiempo', 10, 'right'), C('Tarde', 8, 'right'), C('No llegó', 10, 'right'), C('Sin cita', 10, 'right'), C('Esperados', 11, 'right'), C('% Cumpl. general', 16, 'center'), C('% Cumpl. de cita', 16, 'center')],
      rows: rows.map(({ d, date, x }) => [d, dmy(date), x.programadas, x.ontime, x.late, x.absent, x.sc, x.esperados, fmtP(x.cumpGen), fmtP(x.cumpCita)]),
      total: ['TOTAL', '', t.programadas, t.ontime, t.late, t.absent, t.sc, t.esperados, fmtP(t.cumpGen), fmtP(t.cumpCita)] }),
  ] }
}

function provSection(data: AppData, cfg: Config, f: (d: string) => boolean, title: string, sub: string): Section {
  const list = providerStats(data, f).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
  const lv = list.map(e => level(e, cfg))
  return { name: 'Proveedores', title, subtitle: sub, blocks: [
    { type: 'kpis', items: [
      { label: 'Proveedores', value: list.length, note: 'con movimiento', tone: 'blue' },
      { label: 'Excelentes', value: lv.filter(x => x[1] === 'g').length, note: `cumplimiento ≥ ${cfg.metaCump}%`, tone: 'green' },
      { label: 'Regulares', value: lv.filter(x => x[1] === 'o').length, note: `60% – ${cfg.metaCump - 1}%`, tone: 'orange' },
      { label: 'Críticos', value: lv.filter(x => x[1] === 'r').length, note: 'menos de 60%', tone: 'red' },
    ] },
    tableT({ cols: [C('#', 5, 'center'), C('Proveedor', 30), C('Citas', 8, 'right'), C('A tiempo', 10, 'right'), C('Tarde', 8, 'right'), C('No llegó', 10, 'right'), C('Sin cita', 10, 'right'), C('Puntualidad', 12, 'center'), C('Retraso prom.', 14, 'center'), C('Cumplimiento', 13, 'center'), C('Última visita', 13, 'center'), C('Nivel', 12, 'center')],
      rows: list.map((e, i) => [i + 1, e.name, e.prog, e.ontime, e.late, e.absent, e.sc, fmtP(e.punt), e.late ? e.delayProm + ' min' : '—', fmtP(e.cump), e.last ? dmy(e.last) : '—', lv[i][0].toUpperCase()]),
      tones: colTones(12, 11, i => T[lv[i][1]], list.length) }),
  ] }
}

/* ======================= PROVEEDORES ======================= */
export function reportProveedores(data: AppData, cfg: Config, week: string, scope: Scope): Report {
  const sub = scopeLabel(scope, week)
  return { file: `Proveedores_${todayISO()}`, title: 'Proveedores', subtitle: sub,
    sections: [provSection(data, cfg, scopeFilter(scope, week), 'Comportamiento de proveedores', sub)] }
}

/* ======================= AGENDA ======================= */
export function reportAgenda(data: AppData, cfg: Config, week: string): Report {
  const sub = `${weekLabel(week)} · ${cfg.slots} espacios por hora`
  const grid = HOURS.map(h => [`${hh(h)} – ${hh(h + 1)}`, ...DAYS.map((_, di) => {
    const d = addDays(week, di)
    return data.appointments.filter(a => a.date === d && a.hour === h).sort((a, b) => a.slot - b.slot)
      .map(a => `#${a.slot} ${a.provider} · ${ST[a.status]}`).join('\n')
  })])
  const perDay = DAYS.map((_, di) => data.appointments.filter(a => a.date === addDays(week, di)).length)
  const list = data.appointments.filter(a => inWeekF(week)(a.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.hour - b.hour || a.slot - b.slot)
  return { file: `Agenda_${week}`, title: 'Agenda semanal de recepción', subtitle: sub, sections: [
    { name: 'Agenda', title: 'Agenda semanal de recepción', subtitle: sub, blocks: [
      tableT({ cols: [C('Hora', 14, 'center'), ...DAYS.map((d, i) => C(`${d} ${fmtShort(addDays(week, i))}`, 30))], rows: grid,
        total: ['CITAS', ...perDay] }),
    ] },
    { name: 'Citas detalle', title: 'Detalle de citas', subtitle: sub, blocks: [
      tableT({ cols: [C('Fecha', 11, 'center'), C('Día', 6, 'center'), C('Hora', 8, 'center'), C('Esp.', 6, 'center'), C('Proveedor', 28), C('Categoría', 18), C('Pallets', 9, 'right'), C('Estado', 12, 'center'), C('Llegada', 9, 'center'), C('Retraso', 9, 'center'), C('Observaciones', 30)],
        rows: list.map(a => [dmy(a.date), DAYS_SHORT[dow(a.date)], hh(a.hour), '#' + a.slot, a.provider, a.category || '', a.pallets || '', ST[a.status],
          a.status === 'absent' ? '—' : a.arrival || '—', a.delay ? a.delay + ' min' : '—', a.notes]),
        tones: colTones(11, 7, i => ST_TONE[list[i].status], list.length) }),
    ] },
  ] }
}

/* ======================= BITÁCORA ======================= */
export function reportBitacora(data: AppData, cfg: Config, week: string): Report {
  const cols = bitColumns(data, week), n = bitRows(cols), sub = weekLabel(week)
  const rows: Cell[][] = [], tones: (Tone | undefined)[][] = []
  for (let i = 0; i < n; i++) {
    rows.push([i + 1, ...cols.flatMap(c => [c.citas[i]?.provider || '', c.walks[i]?.provider || ''])])
    tones.push([undefined, ...cols.flatMap(c => [c.citas[i] ? (c.citas[i].status === 'late' ? 'orange' : 'green') as Tone : undefined, c.walks[i] ? 'red' as Tone : undefined])])
  }
  const pcts = cols.map(c => pct(c.citas.length, c.citas.length + c.walks.length))
  rows.push(['CANT.', ...cols.flatMap(c => [c.citas.length, c.walks.length])])
  tones.push([undefined, ...cols.flatMap(() => [undefined, undefined])])
  rows.push(['% CUMPL.', ...cols.flatMap((_, i) => [pcts[i] == null ? 'Sin datos' : pcts[i] + '%', ''])])
  tones.push([undefined, ...pcts.flatMap(p => [p == null ? undefined : p >= cfg.metaCump ? 'green' as Tone : p >= 60 ? 'yellow' as Tone : 'red' as Tone, undefined])])
  const r = calc(data, inWeekF(week))
  return { file: `Bitacora_${week}`, title: 'Bitácora de recepción', subtitle: sub, sections: [
    { name: 'Bitácora', title: 'Bitácora de recepción', subtitle: sub, blocks: [
      { type: 'kpis', items: [
        { label: '% Cumplimiento de cita', value: fmtP(r.cumpCita), note: `${r.atendCC} con cita · ${r.sc} sin cita · meta ${cfg.metaCump}%`, tone: r.cumpCita == null ? 'gray' : r.cumpCita >= cfg.metaCump ? 'green' : r.cumpCita >= 60 ? 'orange' : 'red' },
        { label: 'Puntualidad', value: fmtP(r.punt), note: `${r.ontime} a tiempo · ${r.late} tarde`, tone: r.punt == null ? 'gray' : r.punt >= cfg.metaPunt ? 'green' : 'orange' },
        { label: 'Pendientes', value: r.pending, note: 'aún no llegan', tone: 'blue' },
        { label: 'No llegó', value: r.absent, note: 'inasistencias', tone: r.absent ? 'red' : 'gray' },
      ] },
      tableT({ cols: [C('N°', 12, 'center'), ...cols.flatMap(() => [C('Con cita', 17), C('Sin cita', 17)])],
        groups: [['', 1], ...cols.map((c, i) => [`${DAYS[i]} ${fmtShort(c.date)}`, 2] as [string, number])],
        headTones: [undefined, ...cols.flatMap(() => ['green' as Tone, 'red' as Tone])], rows, tones }),
    ] },
    diasSection(data, week),
    provSection(data, cfg, inWeekF(week), 'Proveedores de la semana', sub),
  ] }
}

/* ======================= PALLETS APROX ======================= */
export function reportPallets(data: AppData, week: string): Report {
  const days = palletDays(data, week), sub = weekLabel(week)
  const cc = days.reduce((s, d) => s + d.total, 0), sc = days.reduce((s, d) => s + d.walkTotal, 0), total = cc + sc
  const pico = days.reduce((m, d) => (d.grand > m.grand ? d : m), days[0])
  const det: Cell[][] = [], tones: (Tone | undefined)[][] = []
  days.forEach((d, i) => {
    d.items.forEach(a => {
      det.push([DAYS_FULL[i], dmy(d.date), hh(a.hour), a.provider, 'CON CITA', catOf(a), a.pallets || '', ST[a.status] + (countsPallets(a) ? '' : ' (no suma)')])
      tones.push([undefined, undefined, undefined, undefined, 'green', undefined, undefined, ST_TONE[a.status]])
    })
    d.walks.forEach(w => {
      det.push([DAYS_FULL[i], dmy(d.date), w.arrival, w.provider, 'SIN CITA', catOf(w), w.pallets || '', 'Llegó sin cita'])
      tones.push([undefined, undefined, undefined, undefined, 'red', undefined, undefined, undefined])
    })
  })
  const cats = palletCategories(days)
  return { file: `Pallets_${week}`, title: 'Pallets aproximados', subtitle: sub, sections: [
    { name: 'Resumen', title: 'Pallets aproximados', subtitle: sub, blocks: [
      { type: 'kpis', items: [
        { label: 'Total de la semana', value: total, note: 'pallets aprox.', tone: 'green' },
        { label: 'Con cita', value: cc, note: `${days.reduce((s, d) => s + d.items.filter(countsPallets).length, 0)} citas`, tone: 'blue' },
        { label: 'Sin cita', value: sc, note: `${days.reduce((s, d) => s + d.walks.length, 0)} ingresos`, tone: 'red' },
        { label: 'Día con más carga', value: pico.grand ? DAYS_FULL[days.indexOf(pico)] : '—', note: pico.grand ? `${pico.grand} pallets` : '', tone: 'orange' },
      ] },
      tableT({ title: 'Pallets por día', cols: [C('Día', 12), C('Fecha', 12, 'center'), C('Citas', 8, 'right'), C('Pallets con cita', 16, 'right'), C('Sin cita', 9, 'right'), C('Pallets sin cita', 16, 'right'), C('Total pallets', 14, 'right')],
        rows: days.map((d, i) => [DAYS_FULL[i], dmy(d.date), d.items.filter(countsPallets).length, d.total, d.walks.length, d.walkTotal, d.grand]),
        total: ['TOTAL', '', '', cc, '', sc, total] }),
      tableT({ title: 'Pallets por categoría', cols: [C('Categoría', 26), C('Citas', 8, 'right'), C('Pallets con cita', 16, 'right'), C('Sin cita', 9, 'right'), C('Pallets sin cita', 16, 'right'), C('Total pallets', 14, 'right'), C('%', 8, 'center')],
        rows: cats.map(c => [c.name, c.citas, c.palletsCita, c.walks, c.palletsWalk, c.pallets, total ? Math.round((c.pallets / total) * 100) + '%' : '—']),
        total: ['TOTAL', '', cc, '', sc, total, '100%'] }),
    ] },
    { name: 'Detalle', title: 'Detalle de pallets por día', subtitle: sub, blocks: [
      tableT({ cols: [C('Día', 11), C('Fecha', 11, 'center'), C('Hora', 8, 'center'), C('Proveedor', 30), C('Tipo', 11, 'center'), C('Categoría', 22), C('Pallets', 9, 'right'), C('Estado', 16, 'center')],
        rows: det, tones, total: ['TOTAL', '', '', '', '', '', total, ''] }),
    ] },
  ] }
}

/* ======================= PALLETS PENDIENTES ======================= */
export function reportLoans(list: PalletLoan[]): Report {
  const sorted = [...list].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
  const open = list.filter(l => balanceOf(l) > 0), prov = pendingByProvider(list)
  const porDevolver = open.reduce((s, l) => s + balanceOf(l), 0)
  const devueltos = list.reduce((s, l) => s + returnedOf(l), 0)
  const oldest = open.reduce<PalletLoan | null>((m, l) => (!m || ageOf(l) > ageOf(m) ? l : m), null)
  const LT: Record<string, Tone> = { pendiente: 'orange', parcial: 'yellow', devuelto: 'green' }
  const ageT = (d: number): Tone => (d > 15 ? 'red' : d > 7 ? 'orange' : 'green')
  const sub = `Al ${fmtLong(todayISO())}`
  const ret = sorted.flatMap(l => l.returns.map(r => ({ l, r }))).sort((a, b) => b.r.date.localeCompare(a.r.date))
  return { file: `Pallets_pendientes_${todayISO()}`, title: 'Pallets pendientes', subtitle: sub, sections: [
    { name: 'Resumen', title: 'Pallets pendientes de devolución', subtitle: sub, blocks: [
      { type: 'kpis', items: [
        { label: 'Pallets por devolver', value: porDevolver, note: `en ${open.length} guías abiertas`, tone: 'orange' },
        { label: 'Proveedores con pendientes', value: prov.length, note: prov[0] ? `mayor: ${prov[0].provider}` : '', tone: 'blue' },
        { label: 'Más antiguo', value: oldest ? ageOf(oldest) + ' días' : '—', note: oldest ? `${oldest.provider} · ${oldest.guide}` : 'sin pendientes', tone: oldest ? ageT(ageOf(oldest)) : 'gray' },
        { label: 'Devueltos (total)', value: devueltos, note: 'pallets retirados', tone: 'green' },
      ] },
      tableT({ title: 'Pendientes por proveedor', cols: [C('Proveedor', 30), C('Guías', 9, 'right'), C('Pallets por devolver', 20, 'right'), C('Días del más antiguo', 20, 'center')],
        rows: prov.map(p => [p.provider, p.guias, p.pallets, p.oldest]), tones: colTones(4, 3, i => ageT(prov[i].oldest), prov.length),
        total: ['TOTAL', open.length, porDevolver, ''] }),
    ] },
    { name: 'Registros', title: 'Registros de pallets', subtitle: sub, blocks: [
      tableT({ cols: [C('Ingreso', 11, 'center'), C('Hora', 7, 'center'), C('Guía', 16), C('Proveedor', 24), C('Tipo', 15), C('Cant.', 7, 'right'), C('Devueltos', 12, 'right'), C('Saldo', 8, 'right'), C('Días', 7, 'center'), C('Responsable', 14), C('Estado', 12, 'center'), C('Últ. devolución', 14, 'center'), C('Observaciones', 26)],
        rows: sorted.map(l => [dmy(l.date), l.time, l.guide, l.provider, l.palletType, l.qty, returnedOf(l), balanceOf(l), ageOf(l), l.responsible, LOAN_ST[statusOf(l)], dmy(lastReturnDate(l)), l.notes]),
        tones: sorted.map(l => { const row: (Tone | undefined)[] = Array(13).fill(undefined); row[8] = statusOf(l) === 'devuelto' ? 'gray' : ageT(ageOf(l)); row[10] = LT[statusOf(l)]; return row }),
        total: ['TOTAL', '', '', '', '', list.reduce((s, l) => s + l.qty, 0), devueltos, porDevolver, '', '', '', '', ''] }),
    ] },
    { name: 'Devoluciones', title: 'Devoluciones registradas', subtitle: sub, blocks: [
      tableT({ cols: [C('Fecha', 11, 'center'), C('Hora', 7, 'center'), C('Guía', 16), C('Proveedor', 26), C('Pallets devueltos', 16, 'right'), C('Entregado por', 16), C('Observación', 30)],
        rows: ret.map(({ l, r }) => [dmy(r.date), r.time, l.guide, l.provider, r.qty, r.by, r.notes]),
        total: ['TOTAL', '', '', '', devueltos, '', ''] }),
    ] },
  ] }
}

/* ======================= CONTROL DE RECHAZOS ======================= */
export function reportRejections(list: Rejection[], label: string): Report {
  const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  const total = list.reduce((s, r) => s + r.rejected, 0)
  const n = (m: string) => list.filter(r => r.reason === m).length
  const byR = groupBy(list, r => r.reason), byP = groupBy(list, r => r.provider)
  const RT: Record<string, Tone> = { 'FALTANTE': 'orange', 'PRODUCTO DAÑADO': 'red', 'PRODUCTO VENCIDO / PRÓXIMO A VENCER': 'purple', 'NO CORRESPONDE AL PEDIDO': 'blue',
    'EMPAQUE DETERIORADO': 'yellow', 'DOCUMENTACIÓN INCOMPLETA': 'blue', 'EXCEDENTE A LA OC': 'green', 'OTRO': 'gray' }
  const sub = 'Periodo: ' + label
  return { file: `Registro_Rechazos_${todayISO()}`, title: 'Control de rechazos', subtitle: sub, sections: [
    { name: 'Resumen', title: 'Registro de rechazos a proveedores', subtitle: sub, blocks: [
      { type: 'kpis', items: [
        { label: 'Total registros', value: list.length, note: `${byP.length} proveedores`, tone: 'blue' },
        { label: 'Unid. rechazadas', value: total, note: byP[0] ? `más: ${byP[0].name}` : '', tone: 'red' },
        { label: 'Faltantes', value: n('FALTANTE'), note: 'registros', tone: 'orange' },
        { label: 'Dañados', value: n('PRODUCTO DAÑADO'), note: 'registros', tone: 'red' },
        { label: 'Excedente a la OC', value: n('EXCEDENTE A LA OC'), note: 'registros', tone: 'green' },
      ] },
      tableT({ title: 'Por motivo', cols: [C('Motivo', 36), C('Registros', 11, 'right'), C('Unidades', 11, 'right'), C('%', 8, 'center')],
        rows: byR.map(g => [g.name, g.registros, g.unidades, total ? Math.round((g.unidades / total) * 100) + '%' : '—']),
        tones: colTones(4, 0, i => RT[byR[i].name], byR.length), total: ['TOTAL', list.length, total, '100%'] }),
      tableT({ title: 'Por proveedor', cols: [C('Proveedor', 36), C('Registros', 11, 'right'), C('Unidades', 11, 'right'), C('%', 8, 'center')],
        rows: byP.map(g => [g.name, g.registros, g.unidades, total ? Math.round((g.unidades / total) * 100) + '%' : '—']), total: ['TOTAL', list.length, total, '100%'] }),
    ] },
    { name: 'Registro Rechazos', title: 'Registro de rechazos', subtitle: sub, blocks: [
      tableT({ cols: [C('N°', 5, 'center'), C('Fecha', 11, 'center'), C('Proveedor', 22), C('N° Guía / Factura', 16), C('Producto', 28), C('Pedida', 9, 'right'), C('Recibida', 9, 'right'), C('Rechazada', 10, 'right'), C('Motivo', 26), C('Factor', 10, 'center'), C('Responsable', 14), C('Observaciones', 24)],
        rows: sorted.map((r, i) => [i + 1, dmy(r.date), r.provider, r.guide, r.product, r.ordered ?? '', r.received ?? '', r.rejected, r.reason, r.unit, r.responsible, r.notes]),
        tones: sorted.map(r => { const row: (Tone | undefined)[] = Array(12).fill(undefined); row[7] = 'red'; row[8] = RT[r.reason]; if (inconsistent(r)) row[6] = 'yellow'; return row }),
        total: ['TOTAL', '', '', '', '', '', '', total, '', '', '', ''] }),
    ] },
  ] }
}

/* ======================= ANÁLISIS ======================= */
export function reportAnalisis(data: AppData, cfg: Config, week: string, scope: Scope): Report {
  const a = analyze(data, cfg, week, scope), sub = scopeLabel(scope, week)
  const prev = calc(data, inWeekF(addDays(week, -7))), cur = calc(data, inWeekF(week))
  const pt = (x: { n: number; on: number }) => pct(x.on, x.n)
  const ptT = (p: number | null): Tone | undefined => p == null ? undefined : p >= cfg.metaPunt ? 'green' : p >= 60 ? 'orange' : 'red'
  const cmp: [string, number | null, number | null, boolean, string][] = [
    ['Citas programadas', cur.programadas, prev.programadas, false, ''], ['Llegaron con cita', cur.atendCC, prev.atendCC, false, ''],
    ['Sin cita', cur.sc, prev.sc, true, ''], ['No llegaron', cur.absent, prev.absent, true, ''],
    ['Cumplimiento general', cur.cumpGen, prev.cumpGen, false, '%'], ['Puntualidad', cur.punt, prev.punt, false, '%'],
    ['Cumplimiento de cita', cur.cumpCita, prev.cumpCita, false, '%'], ['Retraso promedio', cur.late ? cur.delayProm : null, prev.late ? prev.delayProm : null, true, ' min']]
  const fm = (v: number | null, u: string) => (v == null ? '—' : v + u)
  const mxN = a.mxN
  return { file: `Analisis_${todayISO()}`, title: 'Análisis estadístico', subtitle: sub, sections: [
    { name: 'Análisis', title: 'Análisis estadístico', subtitle: sub, blocks: [
      { type: 'kpis', items: [
        { label: 'Hora pico', value: a.peakH < 0 ? '—' : hh(a.peakH), note: `${a.peakN} movimientos`, tone: 'blue' },
        { label: 'Día más cargado', value: a.peakD < 0 ? '—' : DAYS_FULL[a.peakD], note: `${a.peakDN} movimientos`, tone: 'blue' },
        { label: 'Más frecuente', value: a.freq ? a.freq.name : '—', note: a.freq ? a.freq.total + ' atenciones' : '', tone: 'purple' },
        { label: 'Mayor retraso', value: a.maxDel ? a.maxDel.delay + ' min' : '—', note: a.maxDel ? a.maxDel.provider : 'sin tardanzas', tone: 'orange' },
        { label: 'Mejor cumplimiento', value: a.best ? a.best.name : '—', note: a.best ? `${a.best.cump}% en ${a.best.total} visitas` : '', tone: 'green' },
        { label: 'A vigilar', value: a.worst && a.worst.cump! < cfg.metaCump ? a.worst.name : '—', note: a.worst && a.worst.cump! < cfg.metaCump ? `${a.worst.cump}%` : 'nadie bajo la meta', tone: 'red' },
      ] },
      tableT({ title: 'Mapa de carga: día × hora (citas + sin cita)', cols: [C('Hora', 10, 'center'), ...DAYS_SHORT.map(d => C(d, 9, 'center'))],
        rows: HOURS.map((h, hi) => [hh(h), ...DAYS.map((_, d) => a.mat[d][hi].n || '')]),
        tones: HOURS.map((_, hi) => [undefined, ...DAYS.map((_, d) => { const k = a.mat[d][hi].n / mxN; return !a.mat[d][hi].n ? undefined : k > .66 ? 'red' as Tone : k > .33 ? 'orange' as Tone : 'blue' as Tone })]) }),
      tableT({ title: 'Puntualidad por franja horaria', cols: [C('Hora', 10, 'center'), C('Llegadas', 10, 'right'), C('A tiempo', 10, 'right'), C('% a tiempo', 12, 'center')],
        rows: a.byHour.map(x => [x.l, x.n, x.on, fmtP(pt(x))]), tones: colTones(4, 3, i => ptT(pt(a.byHour[i])), a.byHour.length) }),
      tableT({ title: 'Puntualidad por día', cols: [C('Día', 10, 'center'), C('Llegadas', 10, 'right'), C('A tiempo', 10, 'right'), C('% a tiempo', 12, 'center')],
        rows: a.byDay.map(x => [x.l, x.n, x.on, fmtP(pt(x))]), tones: colTones(4, 3, i => ptT(pt(a.byDay[i])), a.byDay.length) }),
      tableT({ title: 'Con cita vs sin cita y ocupación por día', cols: [C('Día', 10, 'center'), C('Con cita', 10, 'right'), C('Sin cita', 10, 'right'), C('Total', 10, 'right'), C(`Ocupación (cap. ${capacityDay(cfg)})`, 18, 'center')],
        rows: a.mix.map((m, i) => [m.l, m.c, m.s, m.c + m.s, a.occ[i].p + '%']) }),
      tableT({ title: 'Distribución de retrasos', cols: [C('Rango', 12, 'center'), C('Tardanzas', 12, 'right')], rows: a.B.map(b => [b.l, b.n]), total: ['TOTAL', a.r.delays.length] }),
      tableT({ title: 'Esta semana vs semana anterior', cols: [C('Indicador', 26), C('Esta semana', 13, 'right'), C('Semana anterior', 15, 'right'), C('Variación', 13, 'center')],
        rows: cmp.map(([n, c, p, , u]) => { const d = c == null || p == null ? null : c - p; return [n, fm(c, u), fm(p, u), d == null ? '—' : (d > 0 ? '▲ +' : d < 0 ? '▼ ' : '= ') + d + (u === '%' ? ' pp' : u)] }),
        tones: colTones(4, 3, i => { const [, c, p, lower] = cmp[i]; if (c == null || p == null || c === p) return undefined; return (lower ? c < p : c > p) ? 'green' : 'red' }, cmp.length) }),
    ] },
  ] }
}

/* ======================= HISTORIAL / TODO ======================= */
const histTable = (ev: HistEvent[]): Block => tableT({
  cols: [C('Fecha', 11, 'center'), C('Día', 6, 'center'), C('Hora', 8, 'center'), C('Proveedor', 28), C('Tipo', 11, 'center'), C('Estado', 12, 'center'), C('Llegada', 9, 'center'), C('Retraso', 9, 'center'), C('Observación', 32)],
  rows: ev.map(e => [dmy(e.date), DAYS_SHORT[dow(e.date)] || 'Dom', e.time, e.provider, e.type, stLabel(e.st), e.arr || '—', e.delay ? e.delay + ' min' : '—', e.notes || '']),
  tones: ev.map(e => { const row: (Tone | undefined)[] = Array(9).fill(undefined); row[4] = e.type === 'Sin cita' ? 'red' : 'green'; row[5] = e.st === 'sc' ? 'red' : ST_TONE[e.st]; return row }),
})
export function reportHistorial(ev: HistEvent[]): Report {
  const sub = `${ev.length} registro(s) según el filtro aplicado`
  return { file: `Historial_${todayISO()}`, title: 'Historial de registros', subtitle: sub,
    sections: [{ name: 'Historial', title: 'Historial de registros', subtitle: sub, blocks: [histTable(ev)] }] }
}
export function reportAll(data: AppData, cfg: Config, ev: HistEvent[]): Report {
  const sub = 'Todos los registros del sistema'
  return { file: `ProviControl_Todo_${todayISO()}`, title: 'Exportación completa', subtitle: sub, sections: [
    { name: 'Todos los registros', title: 'Todos los registros', subtitle: sub, blocks: [histTable(ev)] },
    provSection(data, cfg, () => true, 'Proveedores (todo el historial)', sub),
  ] }
}
