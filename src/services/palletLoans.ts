import { supabase } from './supabase'
import { writeXlsx } from './exportExcel'
import { parse, todayISO } from '../utils/date'
import { uid } from '../utils/format'

/* ---------- Modelo ---------- */

/** Una devolución (puede ser parcial). */
export interface LoanReturn { date: string; time: string; qty: number; by: string; notes: string }

/** Pallets que un proveedor dejó en el CD con su guía y que debe llevarse. */
export interface PalletLoan {
  id: string; date: string; time: string; provider: string; guide: string; qty: number
  palletType: string; responsible: string; notes: string; returns: LoanReturn[]; createdAt: string
}

export type LoanStatus = 'pendiente' | 'parcial' | 'devuelto'
export const LOAN_ST: Record<LoanStatus, string> = { pendiente: 'PENDIENTE', parcial: 'PARCIAL', devuelto: 'DEVUELTO' }
export const PALLET_TYPES = ['CHEP', 'PALLET PERÚ', 'PROPIO (CD)', 'DEL PROVEEDOR', 'OTRO']

export const returnedOf = (l: PalletLoan) => l.returns.reduce((s, r) => s + (r.qty || 0), 0)
export const balanceOf = (l: PalletLoan) => Math.max(0, l.qty - returnedOf(l))
export const statusOf = (l: PalletLoan): LoanStatus => {
  const r = returnedOf(l)
  return r >= l.qty ? 'devuelto' : r > 0 ? 'parcial' : 'pendiente'
}
export const lastReturnDate = (l: PalletLoan) => l.returns.reduce((m, r) => (r.date > m ? r.date : m), '')

const daysBetween = (a: string, b: string) => Math.max(0, Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000))
/** Días que lleva (o llevó) el pallet en el CD: hasta hoy si sigue pendiente, hasta la última devolución si ya se cerró. */
export const ageOf = (l: PalletLoan, today = todayISO()) =>
  daysBetween(l.date, statusOf(l) === 'devuelto' ? lastReturnDate(l) || today : today)
/** Tono de antigüedad: hasta 7 días normal, 8–15 alerta, más de 15 crítico. */
export const ageTone = (d: number) => (d > 15 ? 'r' : d > 7 ? 'o' : 'g')

/* ---------- Base de datos ---------- */

const toLoan = (r: any): PalletLoan => ({
  id: r.id, date: r.date, time: r.time ?? '', provider: r.provider, guide: r.guide, qty: r.qty,
  palletType: r.pallet_type ?? '', responsible: r.responsible ?? '', notes: r.notes ?? '',
  returns: Array.isArray(r.returns) ? r.returns : [], createdAt: r.created_at ?? '',
})
const fromLoan = (l: PalletLoan) => ({
  id: l.id, date: l.date, time: l.time, provider: l.provider, guide: l.guide, qty: l.qty,
  pallet_type: l.palletType, responsible: l.responsible, notes: l.notes, returns: l.returns,
})

/** La tabla no existe todavía (no se ejecutó supabase/pallets_prestamo.sql). */
export class MissingTableError extends Error {}
const missingTable = (e: { code?: string; message: string }) =>
  e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message)
const fail = (e: { code?: string; message: string }): never => {
  throw missingTable(e) ? new MissingTableError(e.message) : new Error(e.message)
}

const PAGE = 1000
export async function loadLoans(): Promise<PalletLoan[]> {
  const out: PalletLoan[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('pallet_loans').select('*').order('date', { ascending: false }).range(from, from + PAGE - 1)
    if (error) fail(error)
    out.push(...(data as any[]).map(toLoan))
    if (!data || data.length < PAGE) break
  }
  return out
}
export async function saveLoan(l: PalletLoan) {
  const { error } = await supabase.from('pallet_loans').upsert(fromLoan(l))
  if (error) fail(error)
}
export async function saveLoans(list: PalletLoan[]) {
  for (let i = 0; i < list.length; i += 500) {
    const { error } = await supabase.from('pallet_loans').upsert(list.slice(i, i + 500).map(fromLoan))
    if (error) fail(error)
  }
}
export async function deleteLoan(id: string) {
  const { error } = await supabase.from('pallet_loans').delete().eq('id', id)
  if (error) fail(error)
}

/* ---------- Resumen por proveedor ---------- */

export interface LoanProvider { provider: string; guias: number; pallets: number; oldest: number }
export function pendingByProvider(list: PalletLoan[]): LoanProvider[] {
  const m = new Map<string, LoanProvider>()
  list.filter(l => balanceOf(l) > 0).forEach(l => {
    const e = m.get(l.provider) ?? { provider: l.provider, guias: 0, pallets: 0, oldest: 0 }
    e.guias++; e.pallets += balanceOf(l); e.oldest = Math.max(e.oldest, ageOf(l)); m.set(l.provider, e)
  })
  return [...m.values()].sort((a, b) => b.pallets - a.pallets || a.provider.localeCompare(b.provider))
}

/* ---------- Excel ---------- */

const dmy = (iso: string) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }

export function exportLoans(list: PalletLoan[]) {
  const sorted = [...list].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
  const pend = list.filter(l => balanceOf(l) > 0)
  const prov = pendingByProvider(list)
  const resumen: any[][] = [
    ['CONTROL DE PALLETS — PALLETS PENDIENTES'],
    ['Generado: ' + new Date().toLocaleString('es-PE')],
    [],
    ['PALLETS POR DEVOLVER', 'GUÍAS PENDIENTES', 'PROVEEDORES CON PENDIENTES', 'PALLETS DEVUELTOS (TOTAL)'],
    [pend.reduce((s, l) => s + balanceOf(l), 0), pend.length, prov.length, list.reduce((s, l) => s + returnedOf(l), 0)],
    [],
    ['PENDIENTES POR PROVEEDOR'],
    ['Proveedor', 'Guías', 'Pallets por devolver', 'Días del más antiguo'],
    ...(prov.length ? prov.map(p => [p.provider, p.guias, p.pallets, p.oldest]) : [['Sin pallets pendientes']]),
  ]
  const registros: any[][] = [
    ['Fecha ingreso', 'Hora', 'Guía', 'Proveedor', 'Cantidad', 'Devueltos', 'Saldo', 'Tipo de pallet', 'Responsable', 'Observaciones', 'Estado', 'Última devolución', 'Días'],
    ...sorted.map(l => [dmy(l.date), l.time, l.guide, l.provider, l.qty, returnedOf(l), balanceOf(l), l.palletType, l.responsible, l.notes,
      LOAN_ST[statusOf(l)], dmy(lastReturnDate(l)), ageOf(l)]),
  ]
  const devol: any[][] = [
    ['Fecha devolución', 'Hora', 'Guía', 'Proveedor', 'Pallets devueltos', 'Entregado por', 'Observación'],
    ...sorted.flatMap(l => l.returns.map(r => [dmy(r.date), r.time, l.guide, l.provider, r.qty, r.by, r.notes]))
      .sort((a, b) => String(b[0]).split('/').reverse().join('').localeCompare(String(a[0]).split('/').reverse().join(''))),
  ]
  return writeXlsx([
    { name: 'Resumen', cols: [30, 18, 26, 24], aoa: resumen },
    { name: 'Registros', cols: [12, 7, 14, 26, 9, 10, 8, 15, 16, 30, 11, 15, 6], aoa: registros },
    { name: 'Devoluciones', cols: [15, 7, 14, 26, 15, 16, 30], aoa: devol },
  ], `Pallets_pendientes_${todayISO()}`)
}

/* ---------- Importar el Excel del "Control de Pallets" anterior (hoja Registros) ---------- */

const key = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
/** Acepta dd/mm/aaaa, aaaa-mm-dd o número de fecha de Excel. */
function toISO(v: unknown): string {
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/)
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  if (/^\d{5}$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + +s * 86400000); return d.toISOString().slice(0, 10) }
  return ''
}
const hm = (v: unknown) => { const m = String(v ?? '').match(/(\d{1,2}):(\d{2})/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '' }

export async function parseLoansFile(file: File): Promise<PalletLoan[]> {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
  const out: PalletLoan[] = []
  for (const name of wb.SheetNames) {
    const rows: string[][] = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' })
    const head = rows.findIndex(r => { const ks = r.map(key); return ks.includes('guia') && ks.includes('proveedor') })
    if (head < 0) continue
    const ks = rows[head].map(key)
    const col = (...names: string[]) => ks.findIndex(k => names.includes(k))
    const c = {
      fecha: col('fechaingreso', 'fecha'), hora: col('hora'), guia: col('guia'), prov: col('proveedor'),
      cant: col('cantidad', 'cant'), tipo: col('tipodepallet', 'pallet', 'tipo'), resp: col('responsable'),
      obs: col('observaciones', 'obs'), est: col('estado'), fdev: col('fechadevolucion'), hdev: col('horadevolucion'),
    }
    for (const r of rows.slice(head + 1)) {
      const provider = String(r[c.prov] ?? '').trim().toUpperCase(), guide = String(r[c.guia] ?? '').trim().toUpperCase()
      const date = toISO(r[c.fecha]), qty = Math.round(+String(r[c.cant] ?? '').replace(',', '.'))
      if (!provider || !guide || !date || !(qty > 0)) continue
      const devuelto = key(r[c.est]) === 'devuelto'
      out.push({
        id: uid(), date, time: hm(r[c.hora]), provider, guide, qty,
        palletType: String(r[c.tipo] ?? '').trim().toUpperCase(), responsible: String(r[c.resp] ?? '').trim().toUpperCase(),
        notes: String(r[c.obs] ?? '').trim().toUpperCase(),
        returns: devuelto ? [{ date: toISO(r[c.fdev]) || date, time: hm(r[c.hdev]), qty, by: '', notes: 'IMPORTADO' }] : [],
        createdAt: '',
      })
    }
    if (out.length) break
  }
  return out
}
