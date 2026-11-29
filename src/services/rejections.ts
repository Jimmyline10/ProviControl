import { supabase } from './supabase'
import { writeXlsx } from './exportExcel'
import { todayISO } from '../utils/date'
import { uid } from '../utils/format'

/* ---------- Modelo ---------- */

export interface Rejection {
  id: string; date: string; provider: string; guide: string; product: string
  /** null = no se anotó */
  ordered: number | null; received: number | null; rejected: number
  reason: string; unit: string; responsible: string; notes: string; createdAt: string
}

export const REASONS = ['FALTANTE', 'PRODUCTO DAÑADO', 'PRODUCTO VENCIDO / PRÓXIMO A VENCER', 'NO CORRESPONDE AL PEDIDO',
  'EMPAQUE DETERIORADO', 'DOCUMENTACIÓN INCOMPLETA', 'EXCEDENTE A LA OC', 'OTRO']
export const UNITS = ['UNIDAD', 'CAJA', 'PAQUETE', 'SACO', 'BOLSA', 'BIDÓN', 'OTRO']
/** Color de cada motivo (el mismo en etiquetas y barras). */
export const REASON_COLOR: Record<string, string> = {
  'FALTANTE': '#ff9a3d', 'PRODUCTO DAÑADO': '#ff5c5c', 'PRODUCTO VENCIDO / PRÓXIMO A VENCER': '#e040fb',
  'NO CORRESPONDE AL PEDIDO': '#4f9bff', 'EMPAQUE DETERIORADO': '#ffd43b', 'DOCUMENTACIÓN INCOMPLETA': '#2dd4bf',
  'EXCEDENTE A LA OC': '#a3e635', 'OTRO': '#94a3b8',
}
export const reasonColor = (r: string) => REASON_COLOR[r] ?? '#94a3b8'

/** Rechazada mayor que recibida: probablemente un error de digitación. */
export const inconsistent = (r: Rejection) => r.received != null && r.rejected > r.received

/* ---------- Base de datos ---------- */

const toRej = (r: any): Rejection => ({
  id: r.id, date: r.date, provider: r.provider, guide: r.guide ?? '', product: r.product,
  ordered: r.qty_ordered, received: r.qty_received, rejected: r.qty_rejected,
  reason: r.reason ?? '', unit: r.unit ?? '', responsible: r.responsible ?? '', notes: r.notes ?? '', createdAt: r.created_at ?? '',
})
const fromRej = (r: Rejection) => ({
  id: r.id, date: r.date, provider: r.provider, guide: r.guide, product: r.product,
  qty_ordered: r.ordered, qty_received: r.received, qty_rejected: r.rejected,
  reason: r.reason, unit: r.unit, responsible: r.responsible, notes: r.notes,
})

export class MissingTableError extends Error {}
const missingTable = (e: { code?: string; message: string }) =>
  e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message)
const fail = (e: { code?: string; message: string }): never => {
  throw missingTable(e) ? new MissingTableError(e.message) : new Error(e.message)
}

const PAGE = 1000
export async function loadRejections(): Promise<Rejection[]> {
  const out: Rejection[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('rejections').select('*').order('date', { ascending: false }).range(from, from + PAGE - 1)
    if (error) fail(error)
    out.push(...(data as any[]).map(toRej))
    if (!data || data.length < PAGE) break
  }
  return out
}
export async function saveRejection(r: Rejection) {
  const { error } = await supabase.from('rejections').upsert(fromRej(r))
  if (error) fail(error)
}
export async function saveRejections(list: Rejection[]) {
  for (let i = 0; i < list.length; i += 500) {
    const { error } = await supabase.from('rejections').upsert(list.slice(i, i + 500).map(fromRej))
    if (error) fail(error)
  }
}
export async function deleteRejection(id: string) {
  const { error } = await supabase.from('rejections').delete().eq('id', id)
  if (error) fail(error)
}

/* ---------- Agrupaciones ---------- */

export interface Group { name: string; registros: number; unidades: number }
export function groupBy(list: Rejection[], key: (r: Rejection) => string): Group[] {
  const m = new Map<string, Group>()
  list.forEach(r => {
    const k = key(r) || 'SIN DATO', g = m.get(k) ?? { name: k, registros: 0, unidades: 0 }
    g.registros++; g.unidades += r.rejected; m.set(k, g)
  })
  return [...m.values()].sort((a, b) => b.unidades - a.unidades || b.registros - a.registros || a.name.localeCompare(b.name))
}

/* ---------- Excel ---------- */

const dmy = (iso: string) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }

export function exportRejections(list: Rejection[], label: string) {
  const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  const total = list.reduce((s, r) => s + r.rejected, 0)
  const count = (m: string) => list.filter(r => r.reason === m).length
  const registros: any[][] = [
    ['N°', 'FECHA', 'PROVEEDOR', 'N° GUÍA / FACTURA', 'PRODUCTO', 'CANT. PEDIDA', 'CANT. RECIBIDA', 'CANT. RECHAZADA', 'MOTIVO DE RECHAZO', 'FACTOR', 'RESPONSABLE', 'OBSERVACIONES'],
    ...sorted.map((r, i) => [i + 1, dmy(r.date), r.provider, r.guide, r.product, r.ordered ?? '', r.received ?? '', r.rejected, r.reason, r.unit, r.responsible, r.notes]),
  ]
  const resumen: any[][] = [
    ['REGISTRO DE RECHAZOS A PROVEEDORES'],
    ['Periodo: ' + label + ' · Generado: ' + new Date().toLocaleString('es-PE')],
    [],
    ['Total registros', list.length],
    ['Total unid. rechazadas', total],
    ['Faltantes', count('FALTANTE')],
    ['Dañados', count('PRODUCTO DAÑADO')],
    ['Excedente a la OC', count('EXCEDENTE A LA OC')],
    [],
    ['POR MOTIVO', 'Registros', 'Unidades'],
    ...groupBy(list, r => r.reason).map(g => [g.name, g.registros, g.unidades]),
    [],
    ['POR PROVEEDOR', 'Registros', 'Unidades'],
    ...groupBy(list, r => r.provider).map(g => [g.name, g.registros, g.unidades]),
  ]
  return writeXlsx([
    { name: 'Registro Rechazos', cols: [5, 12, 24, 18, 30, 12, 13, 14, 30, 11, 15, 30], aoa: registros },
    { name: 'Resumen', cols: [36, 12, 12], aoa: resumen },
  ], `Registro_Rechazos_Proveedores_${todayISO()}`)
}

/* ---------- Importar el Excel del "Registro de Rechazos" anterior ---------- */

const key = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
function toISO(v: unknown): string {
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/)
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + +s * 86400000).toISOString().slice(0, 10)
  return ''
}
const num = (v: unknown) => { const s = String(v ?? '').trim().replace(',', '.'); if (!s) return null; const n = Math.round(+s); return Number.isFinite(n) && n >= 0 ? n : null }
/** Une el texto importado con el motivo de la lista (sin importar tildes ni mayúsculas). */
const matchList = (v: unknown, list: string[]) => { const k = key(v); return list.find(x => key(x) === k) ?? String(v ?? '').trim().toUpperCase() }

export async function parseRejectionsFile(file: File): Promise<Rejection[]> {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
  const out: Rejection[] = []
  for (const name of wb.SheetNames) {
    const rows: string[][] = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' })
    const head = rows.findIndex(r => { const ks = r.map(key); return ks.includes('proveedor') && ks.includes('producto') })
    if (head < 0) continue
    const ks = rows[head].map(key)
    const col = (...names: string[]) => ks.findIndex(k => names.some(n => k === n || k.startsWith(n)))
    const c = {
      fecha: col('fecha'), prov: col('proveedor'), guia: col('nguia', 'guia'), prod: col('producto'),
      ped: col('cantpedida', 'pedida'), rec: col('cantrecibida', 'recibida'), rech: col('cantrechazada', 'rechazada'),
      mot: col('motivo'), fac: col('factor'), resp: col('responsable'), obs: col('observaciones'),
    }
    for (const r of rows.slice(head + 1)) {
      const provider = String(r[c.prov] ?? '').trim().toUpperCase(), product = String(r[c.prod] ?? '').trim().toUpperCase()
      const rejected = num(r[c.rech])
      if (!provider || !product || !rejected) continue
      out.push({
        id: uid(), date: toISO(r[c.fecha]) || todayISO(), provider, product,
        guide: String(r[c.guia] ?? '').trim().toUpperCase(),
        ordered: num(r[c.ped]), received: num(r[c.rec]), rejected,
        reason: c.mot >= 0 ? matchList(r[c.mot], REASONS) : '', unit: c.fac >= 0 ? matchList(r[c.fac], UNITS) : '',
        responsible: String(r[c.resp] ?? '').trim().toUpperCase(), notes: c.obs >= 0 ? String(r[c.obs] ?? '').trim().toUpperCase() : '',
        createdAt: '',
      })
    }
    if (out.length) break
  }
  return out
}
