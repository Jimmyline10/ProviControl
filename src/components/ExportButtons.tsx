import { useState } from 'react'
import { useUI } from '../context/UIContext'
import { downloadExcel, downloadPdf, notifyReport, Report } from '../services/report'
import { Icon } from './Icon'

interface Props {
  /** Arma el reporte; si devuelve un texto, se muestra como aviso y no se exporta. */
  build: () => Report | string
  /** PDF propio del módulo (ej. la grilla de la Agenda); si no, se usa el reporte. */
  pdf?: () => Promise<unknown>
  sm?: boolean
}

/** Botones "Excel" y "PDF" con el mismo reporte ordenado. */
export function ExportButtons({ build, pdf, sm }: Props) {
  const { toast } = useUI()
  const [busy, setBusy] = useState<'' | 'Excel' | 'PDF'>('')
  const run = (kind: 'Excel' | 'PDF') => {
    if (busy) return
    let p: Promise<unknown>
    if (kind === 'PDF' && pdf) p = pdf()
    else {
      const rep = build()
      if (typeof rep === 'string') { toast(rep); return }
      p = kind === 'Excel' ? downloadExcel(rep) : downloadPdf(rep)
    }
    setBusy(kind)
    notifyReport(kind, p, toast).finally(() => setBusy(''))
  }
  const cls = 'btn ' + (sm ? 'sm ' : '')
  return (
    <span className="export-btns no-print">
      <button className={cls + 'green'} disabled={!!busy} onClick={() => run('Excel')}><Icon name="download" size={sm ? 14 : 15} />{busy === 'Excel' ? 'Generando…' : 'Excel'}</button>
      <button className={cls + 'pdf'} disabled={!!busy} onClick={() => run('PDF')}><Icon name="fileText" size={sm ? 14 : 15} />{busy === 'PDF' ? 'Generando…' : 'PDF'}</button>
    </span>
  )
}
