import { useState } from 'react'
import { PALLET_CATEGORIES } from '../../constants'
import { useApp } from '../../context/AppContext'
import { useUI } from '../../context/UIContext'
import type { Walkin } from '../../types'
import { mondayOf, nowHM, toMin, todayISO } from '../../utils/date'
import { uid } from '../../utils/format'
import { Modal } from '../Modal'
import { ProviderDatalist } from '../ProviderDatalist'

export function WalkForm({ w }: { w?: Walkin }) {
  const { data, saveWalkin, setWeek } = useApp()
  const { toast, closeDialog } = useUI()
  const [prov, setProv] = useState(w?.provider ?? '')
  const [date, setDate] = useState(w?.date ?? todayISO())
  const [arr, setArr] = useState(w?.arrival ?? nowHM())
  const [notes, setNotes] = useState(w?.notes ?? '')
  const [pallets, setPallets] = useState(w?.pallets ? String(w.pallets) : '')
  const [category, setCategory] = useState(w?.category ?? '')
  const categories = [...new Set([...PALLET_CATEGORIES, ...[...data.appointments, ...data.walkins].map(x => x.category?.trim().toUpperCase()).filter(Boolean)])]
    .sort((x, y) => x.localeCompare(y))

  const save = () => {
    if (w && w.date < todayISO()) { toast('Este registro es de un día anterior y ya no se puede editar.'); return false }
    const provider = prov.trim().toUpperCase()
    if (provider.length < 2) { toast('Escriba el nombre del proveedor.'); return false }
    if (!date || toMin(arr) == null) { toast('Complete el día y la hora de llegada.'); return false }
    const pal = pallets.trim() === '' ? 0 : Number(pallets)
    if (!Number.isInteger(pal) || pal < 0 || pal > 999) { toast('La cantidad de pallets debe ser un número entero entre 0 y 999.'); return false }
    saveWalkin({ id: w?.id ?? uid(), provider, date, arrival: arr, notes: notes.trim().toUpperCase(),
      createdAt: w?.createdAt ?? new Date().toISOString(), demo: w?.demo ?? false, pallets: pal, category: category.trim().toUpperCase() })
    toast(w ? 'Registro actualizado.' : 'Sin cita registrado.')
    setWeek(mondayOf(date))
  }

  return (
    <Modal title={w ? 'Editar registro sin cita' : 'Registrar sin cita'} sub="Ingreso no programado. Reduce el cumplimiento de agenda."
      onClose={closeDialog} buttons={[{ label: 'Cancelar' }, { label: 'Guardar', cls: 'primary', onClick: save }]}>
      <ProviderDatalist />
      <div className="form-body" style={{ padding: 0 }}>
        <div className="field"><label htmlFor="wProv">Proveedor *</label>
          <input id="wProv" list="provList" maxLength={120} autoComplete="off" autoFocus value={prov}
            onChange={e => setProv(e.target.value.toUpperCase())} placeholder="Nombre del proveedor" /></div>
        <div className="form-2col">
          <div className="field"><label htmlFor="wDate">Día *</label>
            <input id="wDate" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
          <div className="field"><label htmlFor="wArr">Hora de llegada *</label>
            <input id="wArr" type="time" value={arr} onChange={e => setArr(e.target.value)} /></div>
        </div>
        <div className="form-2col">
          <div className="field"><label htmlFor="wPallets">Cantidad de pallets aprox.</label>
            <input id="wPallets" type="number" inputMode="numeric" min={0} max={999} step={1} value={pallets}
              onChange={e => setPallets(e.target.value)} placeholder="Ej. 10" /></div>
          <div className="field"><label htmlFor="wCat">Categoría</label>
            <input id="wCat" list="walkCatList" maxLength={60} autoComplete="off" value={category}
              onChange={e => setCategory(e.target.value.toUpperCase())} placeholder="Ej. ABARROTES" />
            <datalist id="walkCatList">{categories.map(c => <option key={c} value={c} />)}</datalist></div>
        </div>
        <div className="field"><label htmlFor="wNotes">Observaciones</label>
          <textarea id="wNotes" rows={2} value={notes} onChange={e => setNotes(e.target.value.toUpperCase())} placeholder="Motivo, incidencia…" /></div>
      </div>
    </Modal>
  )
}
