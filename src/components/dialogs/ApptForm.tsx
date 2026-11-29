import { useState } from 'react'
import { HOURS, PALLET_CATEGORIES, ST } from '../../constants'
import { useApp } from '../../context/AppContext'
import { useUI } from '../../context/UIContext'
import { applyArrival, pickSlot, slotTaken } from '../../logic/appointments'
import type { Appointment, Status } from '../../types'
import { hh, mondayOf, todayISO } from '../../utils/date'
import { uid } from '../../utils/format'
import { Modal } from '../Modal'
import { ProviderDatalist } from '../ProviderDatalist'

interface Props { a?: Appointment; pre?: { date?: string; hour?: number; slot?: number } }

export function ApptForm({ a, pre }: Props) {
  const { data, cfg, saveAppointment, setWeek } = useApp()
  const { toast, closeDialog } = useUI()
  const isNew = !a
  const want = a ? `${a.hour}:${a.slot}` : pre?.hour ? `${pre.hour}:${pre.slot}` : ''
  const [prov, setProv] = useState(a?.provider ?? '')
  const [date, setDate] = useState(a?.date ?? pre?.date ?? todayISO())
  const [slot, setSlot] = useState(() => pickSlot(data, cfg, date, want, a?.id))
  const [status, setStatus] = useState<Status>(a?.status ?? 'pending')
  const [arr, setArr] = useState(a?.arrival ?? '')
  const [notes, setNotes] = useState(a?.notes ?? '')
  const [pallets, setPallets] = useState(a?.pallets ? String(a.pallets) : '')
  const [category, setCategory] = useState(a?.category ?? '')
  const categories = [...new Set([...PALLET_CATEGORIES, ...data.appointments.map(x => x.category?.trim()).filter(Boolean)])]
    .sort((x, y) => x.localeCompare(y))

  const onDate = (d: string) => { setDate(d); setSlot(pickSlot(data, cfg, d, want, a?.id)) }

  const save = () => {
    const provider = prov.trim(), [h, s] = slot.split(':').map(Number)
    if (provider.length < 2) { toast('Escriba el nombre del proveedor.'); return false }
    if (!date) { toast('Elija el día.'); return false }
    if (!slot || slotTaken(data, date, h, s, a?.id)) { toast('Ese espacio ya está ocupado.'); return false }
    const pal = pallets.trim() === '' ? 0 : Number(pallets)
    if (!Number.isInteger(pal) || pal < 0 || pal > 999) { toast('La cantidad de pallets debe ser un número entero entre 0 y 999.'); return false }
    const cat = category.trim()
    if (!a) {
      saveAppointment({ id: uid(), provider, date, hour: h, slot: s, status: 'pending', arrival: '', delay: 0,
        notes: notes.trim(), createdAt: new Date().toISOString(), demo: false, pallets: pal, category: cat })
      toast('Cita programada.')
    } else {
      const base = { ...a, provider, date, hour: h, slot: s, notes: notes.trim(), pallets: pal, category: cat }
      saveAppointment(status === 'ontime' || status === 'late'
        ? applyArrival(base, status, arr || hh(h)) : { ...base, status, arrival: '', delay: 0 })
      toast('Cita actualizada.')
    }
    setWeek(mondayOf(date))
  }

  return (
    <Modal title={isNew ? 'Programar proveedor' : 'Editar cita'} sub={isNew ? 'Proveedor, día y hora son obligatorios. Pallets y categoría ayudan a planificar la descarga.' : ''}
      onClose={closeDialog} buttons={[{ label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: save }]}>
      <ProviderDatalist />
      <div className="form-body" style={{ padding: 0 }}>
        <div className="field"><label htmlFor="mProv">Proveedor *</label>
          <input id="mProv" list="provList" maxLength={120} autoComplete="off" autoFocus value={prov}
            onChange={e => setProv(e.target.value)} placeholder="Ej. ALICORP" /></div>
        <div className="field"><label htmlFor="mDate">Día *</label>
          <input id="mDate" type="date" value={date} onChange={e => onDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="mSlot">Hora y espacio *</label>
          <select id="mSlot" value={slot} onChange={e => setSlot(e.target.value)}>
            {HOURS.flatMap(h => Array.from({ length: cfg.slots }, (_, i) => i + 1).map(s => {
              const occ = slotTaken(data, date, h, s, a?.id)
              return <option key={`${h}:${s}`} value={`${h}:${s}`} disabled={occ}>{hh(h)} · Espacio {s}{occ ? ' (ocupado)' : ''}</option>
            }))}
          </select></div>
        <div className="form-2col">
          <div className="field"><label htmlFor="mPallets">Cantidad de pallets aprox.</label>
            <input id="mPallets" type="number" inputMode="numeric" min={0} max={999} step={1} value={pallets}
              onChange={e => setPallets(e.target.value)} placeholder="Ej. 15" /></div>
          <div className="field"><label htmlFor="mCat">Categoría</label>
            <input id="mCat" list="catList" maxLength={60} autoComplete="off" value={category}
              onChange={e => setCategory(e.target.value)} placeholder="Ej. Abarrotes" />
            <datalist id="catList">{categories.map(c => <option key={c} value={c} />)}</datalist></div>
        </div>
        {!isNew && <>
          <div className="field"><label htmlFor="mStatus">Estado</label>
            <select id="mStatus" value={status} onChange={e => setStatus(e.target.value as Status)}>
              {Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></div>
          <div className="field"><label htmlFor="mArr">Hora de llegada</label>
            <input id="mArr" type="time" value={arr} onChange={e => setArr(e.target.value)} /></div>
        </>}
        <div className="field"><label htmlFor="mNotes">Observación (opcional)</label>
          <textarea id="mNotes" rows={2} value={notes} onChange={e => setNotes(e.target.value)} /></div>
      </div>
    </Modal>
  )
}
