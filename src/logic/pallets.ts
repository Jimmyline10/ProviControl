import { DAYS } from '../constants'
import type { AppData, Appointment, Walkin } from '../types'
import { addDays } from '../utils/date'

export const SIN_CATEGORIA = 'SIN CATEGORÍA'
export const catOf = (a: Appointment) => a.category?.trim().toUpperCase() || SIN_CATEGORIA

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

export interface PalletCat { name: string; citas: number; pallets: number }

/** Por categoría (solo con cita: las llegadas sin cita no tienen categoría). */
export function palletCategories(days: PalletDay[]): PalletCat[] {
  const m = new Map<string, PalletCat>()
  days.flatMap(d => d.items).filter(countsPallets).forEach(a => {
    const k = catOf(a), e = m.get(k) ?? { name: k, citas: 0, pallets: 0 }
    e.citas++; e.pallets += a.pallets || 0; m.set(k, e)
  })
  return [...m.values()].sort((a, b) => b.pallets - a.pallets || a.name.localeCompare(b.name))
}
