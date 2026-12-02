import { DAYS } from '../constants'
import type { AppData, Appointment, Walkin } from '../types'
import { addDays } from '../utils/date'

export const SIN_CATEGORIA = 'SIN CATEGORÍA'
export const catOf = (x: { category?: string }) => x.category?.trim().toUpperCase() || SIN_CATEGORIA

/** Las citas marcadas "No llegó" se muestran, pero no suman al total aproximado. */
export const countsPallets = (a: Appointment) => a.status !== 'absent'

export interface PalletDay {
  day: string; date: string
  /** Con cita (Agenda) */
  items: Appointment[]; total: number; sinDato: number
  /** Sin cita (Bitácora > + Sin cita) */
  walks: Walkin[]; walkTotal: number
  /** Con cita + sin cita */
  grand: number
}

/** Citas y llegadas sin cita de la semana, agrupadas por día (lunes a sábado). */
export function palletDays(data: AppData, week: string,
  match: (a: Appointment) => boolean = () => true, matchWalk: (w: Walkin) => boolean = () => true): PalletDay[] {
  return DAYS.map((day, i) => {
    const date = addDays(week, i)
    const items = data.appointments.filter(a => a.date === date && match(a))
      .sort((x, y) => x.hour - y.hour || x.slot - y.slot)
    const walks = data.walkins.filter(w => w.date === date && matchWalk(w))
      .sort((x, y) => x.arrival.localeCompare(y.arrival))
    const valid = items.filter(countsPallets)
    const total = valid.reduce((s, a) => s + (a.pallets || 0), 0)
    const walkTotal = walks.reduce((s, w) => s + (w.pallets || 0), 0)
    return { day, date, items, total, sinDato: valid.filter(a => !a.pallets).length, walks, walkTotal, grand: total + walkTotal }
  })
}

export interface PalletCat {
  name: string
  citas: number; palletsCita: number
  walks: number; palletsWalk: number
  pallets: number
}

/** Por categoría: con cita y sin cita por separado y su total. */
export function palletCategories(days: PalletDay[]): PalletCat[] {
  const m = new Map<string, PalletCat>()
  const get = (k: string) => m.get(k) ?? { name: k, citas: 0, palletsCita: 0, walks: 0, palletsWalk: 0, pallets: 0 }
  days.flatMap(d => d.items).filter(countsPallets).forEach(a => {
    const e = get(catOf(a)); e.citas++; e.palletsCita += a.pallets || 0; e.pallets += a.pallets || 0; m.set(e.name, e)
  })
  days.flatMap(d => d.walks).forEach(w => {
    const e = get(catOf(w)); e.walks++; e.palletsWalk += w.pallets || 0; e.pallets += w.pallets || 0; m.set(e.name, e)
  })
  return [...m.values()].sort((a, b) => b.pallets - a.pallets || a.name.localeCompare(b.name))
}
