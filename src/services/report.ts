/**
 * Motor de reportes: un mismo reporte se descarga como Excel (con formato) o como PDF.
 * Cada módulo arma un `Report` (secciones con indicadores, tablas y texto) y llama a
 * downloadExcel / downloadPdf. Las librerías se cargan solo al exportar.
 */
import { fmtLong, nowHM, todayISO } from '../utils/date'

export type Cell = string | number | null | undefined
export type Align = 'left' | 'center' | 'right'
export type Tone = 'green' | 'red' | 'orange' | 'yellow' | 'blue' | 'purple' | 'gray'

export interface Col { header: string; width?: number; align?: Align }
export interface Kpi { label: string; value: Cell; note?: string; tone?: Tone }

export type Block =
  | { type: 'kpis'; items: Kpi[] }
  | {
    type: 'table'; title?: string; cols: Col[]; rows: Cell[][]
    /** Fila de totales al pie */
    total?: Cell[]
    /** Fila de encabezado agrupado encima de los títulos: [texto, columnas que abarca, tono] */
    groups?: [string, number, Tone?][]
    /** Color por celda (misma forma que rows); undefined = sin color */
    tones?: (Tone | undefined)[][]
    /** Color del encabezado por columna */
    headTones?: (Tone | undefined)[]
  }
  | { type: 'text'; title?: string; lines: string[] }

export interface Section { name: string; title: string; subtitle?: string; blocks: Block[] }
export interface Report { file: string; title: string; subtitle?: string; sections: Section[] }

/* ---------- paleta (la misma para Excel y PDF) ---------- */
const NAVY = '1F4E79', NAVY_D = '173F66', HEAD = '1E3A5F', ZEBRA = 'F3F6FA', LINE = 'D5DDE7', TEXT = '1E293B', MUTED = '64748B'
/** [fondo claro, texto fuerte] */
const TONES: Record<Tone, [string, string]> = {
  green: ['E3F4DF', '24561A'], red: ['FDE3E1', '9B1C12'], orange: ['FDEBDB', '8A3F08'], yellow: ['FFF4CC', '7A5A00'],
  blue: ['E1ECFB', '17457E'], purple: ['F3E3FB', '6B1F8A'], gray: ['EEF1F5', '475569'],
}
const STRONG: Record<Tone, string> = {
  green: '2E8B3E', red: 'D62F35', orange: 'E07A1F', yellow: 'C99A00', blue: '1D6FD1', purple: '9C27B0', gray: '64748B',
}
const rgb = (h: string): [number, number, number] => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
const isNum = (v: Cell) => typeof v === 'number'
const str = (v: Cell) => (v == null ? '' : String(v))
/** La fuente del PDF no trae algunos símbolos: se reemplazan por equivalentes. */
const CP1252 = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'
const SYM: Record<string, string> = { '≥': '>=', '≤': '<=', '▲': '+', '▼': '-', '↑': '+', '↓': '-', '−': '-', '÷': '/', '×': 'x', '≈': '~', '→': '->', '✓': 'OK', '✔': 'OK', '✕': 'x', '🔒': '' }
/** La fuente del PDF solo trae Latin-1 (+ algunos signos): el resto se reemplaza por un equivalente. */
const pdfStr = (v: Cell) => [...str(v)].map(ch => SYM[ch] ?? (ch.charCodeAt(0) <= 0xff || CP1252.includes(ch) ? ch : '')).join('')
const stamp = () => `Generado el ${fmtLong(todayISO())} a las ${nowHM()}`

/* ====================================================================== */
/*                                 EXCEL                                  */
/* ====================================================================== */

/** Arma el libro de Excel y devuelve sus bytes. */
export async function buildExcel(rep: Report): Promise<ArrayBuffer> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'ProviControl'; wb.created = new Date()
  const thin = { style: 'thin' as const, color: { argb: 'FF' + LINE } }
  const border = { top: thin, left: thin, bottom: thin, right: thin }
  const fillOf = (h: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF' + h } })
  const used = new Set<string>()

  for (const sec of rep.sections) {
    // nombre de hoja único y válido (máx. 31, sin : \ / ? * [ ])
    let name = sec.name.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31) || 'Hoja', k = 2
    while (used.has(name)) name = `${sec.name.slice(0, 27)} (${k++})`
    used.add(name)
    const ws = wb.addWorksheet(name, {
      views: [{ showGridLines: false }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9,
        margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    })
    const tables = sec.blocks.filter(b => b.type === 'table') as Extract<Block, { type: 'table' }>[]
    const kpis = sec.blocks.filter(b => b.type === 'kpis') as Extract<Block, { type: 'kpis' }>[]
    const nCols = Math.max(4, ...tables.map(t => t.cols.length), ...kpis.map(b => Math.min(b.items.length, 6)))

    // anchos: el mayor entre lo pedido y el contenido de cada columna
    const widths = Array.from({ length: nCols }, () => 10)
    tables.forEach(t => t.cols.forEach((c, i) => {
      const content = Math.max(str(c.header).length, ...t.rows.map(r => str(r[i]).length), ...(t.total ? [str(t.total[i]).length] : []))
      widths[i] = Math.max(widths[i], Math.min(c.width ?? content + 3, 60))
    }))
    kpis.forEach(b => b.items.slice(0, 6).forEach((it, i) => { widths[i] = Math.max(widths[i], Math.min(it.label.length + 2, 28)) }))
    ws.columns = widths.map(w => ({ width: w }))

    let r = 1
    const merge = (row: number) => ws.mergeCells(row, 1, row, nCols)
    // Título
    merge(r); const t = ws.getCell(r, 1)
    t.value = sec.title.toUpperCase(); t.font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FFFFFFFF' } }
    t.fill = fillOf(NAVY); t.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }; ws.getRow(r).height = 30; r++
    merge(r); const s = ws.getCell(r, 1)
    s.value = [sec.subtitle || rep.subtitle, stamp()].filter(Boolean).join('   ·   ')
    s.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FFDCE6F2' } }; s.fill = fillOf(NAVY_D)
    s.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }; ws.getRow(r).height = 18; r += 2

    let firstHeadRow = 0
    for (const b of sec.blocks) {
      if (b.type === 'kpis') {
        for (let i = 0; i < b.items.length; i += 6) {
          const chunk = b.items.slice(i, i + 6)
          chunk.forEach((it, j) => {
            const tone = it.tone ?? 'blue'
            const l = ws.getCell(r, j + 1)
            l.value = it.label.toUpperCase(); l.font = { size: 9, bold: true, color: { argb: 'FF' + MUTED } }
            l.fill = fillOf(TONES[tone][0]); l.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; l.border = border
            const v = ws.getCell(r + 1, j + 1)
            v.value = it.value ?? '—'; v.font = { size: 18, bold: true, color: { argb: 'FF' + STRONG[tone] } }
            v.fill = fillOf(TONES[tone][0]); v.alignment = { horizontal: 'center', vertical: 'middle' }; v.border = border
            const n = ws.getCell(r + 2, j + 1)
            n.value = it.note ?? ''; n.font = { size: 8, italic: true, color: { argb: 'FF' + MUTED } }
            n.fill = fillOf(TONES[tone][0]); n.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; n.border = border
          })
          ws.getRow(r).height = 26; ws.getRow(r + 1).height = 30; ws.getRow(r + 2).height = 26
          r += 4
        }
      } else if (b.type === 'text') {
        if (b.title) {
          merge(r); const c = ws.getCell(r, 1); c.value = b.title.toUpperCase()
          c.font = { size: 11, bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fillOf(HEAD); c.alignment = { indent: 1, vertical: 'middle' }
          ws.getRow(r).height = 20; r++
        }
        for (const line of b.lines) {
          merge(r); const c = ws.getCell(r, 1); c.value = line
          c.font = { size: 10, color: { argb: 'FF' + TEXT } }; c.alignment = { wrapText: true, vertical: 'top', indent: 1 }
          ws.getRow(r).height = Math.max(16, Math.ceil(line.length / (widths.reduce((a, x) => a + x, 0) * 1.1)) * 15)
          r++
        }
        r++
      } else {
        const n = b.cols.length
        if (b.title) {
          ws.mergeCells(r, 1, r, Math.max(n, 1)); const c = ws.getCell(r, 1); c.value = b.title.toUpperCase()
          c.font = { size: 11, bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fillOf(STRONG.blue); c.alignment = { indent: 1, vertical: 'middle' }
          ws.getRow(r).height = 20; r++
        }
        if (b.groups) {
          let col = 1
          b.groups.forEach(([label, span, tone]) => {
            if (span > 1) ws.mergeCells(r, col, r, col + span - 1)
            const c = ws.getCell(r, col); c.value = label
            c.font = { size: 10, bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fillOf(tone ? STRONG[tone] : NAVY)
            c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = border
            col += span
          })
          ws.getRow(r).height = 30; r++
        }
        const head = ws.getRow(r)
        b.cols.forEach((c, i) => {
          const cell = head.getCell(i + 1); cell.value = c.header.toUpperCase()
          const ht = b.headTones?.[i]
          cell.font = { size: 10, bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = fillOf(ht ? STRONG[ht] : HEAD)
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.border = border
        })
        head.height = 24
        if (!firstHeadRow) firstHeadRow = r
        const headRow = r; r++
        b.rows.forEach((row, ri) => {
          const xr = ws.getRow(r)
          b.cols.forEach((c, i) => {
            const v = row[i], cell = xr.getCell(i + 1), tone = b.tones?.[ri]?.[i]
            cell.value = v == null || v === '' ? null : v
            cell.border = border
            cell.alignment = { horizontal: c.align ?? (isNum(v) ? 'right' : 'left'), vertical: 'middle', wrapText: true, indent: c.align === 'center' ? 0 : 1 }
            if (tone) { cell.fill = fillOf(TONES[tone][0]); cell.font = { size: 10, bold: true, color: { argb: 'FF' + TONES[tone][1] } } }
            else { cell.font = { size: 10, color: { argb: 'FF' + TEXT } }; if (ri % 2) cell.fill = fillOf(ZEBRA) }
          })
          r++
        })
        if (!b.rows.length) {
          ws.mergeCells(r, 1, r, Math.max(n, 1)); const c = ws.getCell(r, 1); c.value = 'Sin registros'
          c.font = { italic: true, color: { argb: 'FF' + MUTED } }; c.alignment = { horizontal: 'center' }; r++
        }
        if (b.total) {
          const xr = ws.getRow(r)
          b.cols.forEach((c, i) => {
            const v = b.total![i], cell = xr.getCell(i + 1)
            cell.value = v == null || v === '' ? null : v
            cell.font = { size: 10, bold: true, color: { argb: 'FF' + NAVY_D } }; cell.fill = fillOf('DCE6F2')
            cell.border = { ...border, top: { style: 'medium', color: { argb: 'FF' + NAVY } } }
            cell.alignment = { horizontal: c.align ?? (isNum(v) ? 'right' : 'left'), vertical: 'middle', indent: c.align === 'center' ? 0 : 1 }
          })
          xr.height = 20; r++
        }
        // filtro automático en la primera tabla con datos de la hoja
        if (tables[0] === b && b.rows.length && !b.groups) ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: headRow + b.rows.length, column: n } }
        r++
      }
    }
    // congelar título y, si la hoja empieza con una tabla, también su encabezado
    const startsWithTable = sec.blocks[0]?.type === 'table'
    ws.views = [{ state: 'frozen', ySplit: startsWithTable && firstHeadRow ? firstHeadRow : 2, showGridLines: false }]
    ws.headerFooter.oddFooter = `&L&8ProviControl · ${rep.title}&R&8Página &P de &N`
  }

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer
}

export async function downloadExcel(rep: Report) {
  const buf = await buildExcel(rep)
  save(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), rep.file + '.xlsx')
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), a = document.createElement('a')
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/* ====================================================================== */
/*                                  PDF                                   */
/* ====================================================================== */

/** Arma el PDF y devuelve el documento de jsPDF. */
export async function buildPdf(rep: Report) {
  const { jsPDF } = await import('jspdf')
  const at: any = await import('jspdf-autotable')
  // según el empaquetador, la función llega como export nombrado o como default
  const autoTable: (doc: any, opts: any) => void = at.autoTable ?? (typeof at.default === 'function' ? at.default : at.default?.default ?? at.default?.autoTable)
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const W = 297, H = 210, M = 10
  const font = (size: number, style: 'normal' | 'bold' | 'italic' = 'normal') => { doc.setFont('helvetica', style); doc.setFontSize(size) }
  const color = (h: string) => doc.setTextColor(...rgb(h))
  const fill = (h: string) => doc.setFillColor(...rgb(h))

  const header = (sec: Section) => {
    fill(NAVY); doc.rect(0, 0, W, 22, 'F'); fill(NAVY_D); doc.rect(0, 20.5, W, 1.5, 'F')
    color('C4D5EA'); font(7.5, 'bold'); doc.text('PROVICONTROL', M, 7)
    color('FFFFFF'); font(15, 'bold'); doc.text(pdfStr(sec.title.toUpperCase()), M, 13.8)
    color('C4D5EA'); font(8.5); doc.text(pdfStr(sec.subtitle || rep.subtitle || ''), M, 18.4)
    font(7.5); doc.text(stamp(), W - M, 16.5, { align: 'right' })
  }

  rep.sections.forEach((sec, si) => {
    if (si > 0) doc.addPage()
    header(sec)
    let y = 28
    const ensure = (h: number) => { if (y + h > H - 12) { doc.addPage(); header(sec); y = 28 } }

    for (const b of sec.blocks) {
      if (b.type === 'kpis') {
        const per = Math.min(6, b.items.length), gap = 4, w = (W - 2 * M - gap * (per - 1)) / per, h = 21
        for (let i = 0; i < b.items.length; i += per) {
          ensure(h + 4)
          b.items.slice(i, i + per).forEach((it, j) => {
            const x = M + j * (w + gap), tone = it.tone ?? 'blue'
            fill(TONES[tone][0]); doc.roundedRect(x, y, w, h, 2, 2, 'F')
            fill(STRONG[tone]); doc.rect(x, y, 1.4, h, 'F')
            color(MUTED); font(7, 'bold'); doc.text(doc.splitTextToSize(pdfStr(it.label.toUpperCase()), w - 6)[0], x + 4, y + 5.5)
            color(STRONG[tone]); font(15, 'bold'); doc.text(pdfStr(it.value ?? '—'), x + 4, y + 13.5)
            if (it.note) { color(MUTED); font(6.5); doc.text(doc.splitTextToSize(pdfStr(it.note), w - 6)[0], x + 4, y + 18.3) }
          })
          y += h + 5
        }
      } else if (b.type === 'text') {
        if (b.title) { ensure(10); fill(HEAD); doc.rect(M, y, W - 2 * M, 7, 'F'); color('FFFFFF'); font(9, 'bold'); doc.text(pdfStr(b.title.toUpperCase()), M + 2.5, y + 4.8); y += 9 }
        for (const line of b.lines) {
          font(8.5)
          const parts = doc.splitTextToSize(pdfStr(line), W - 2 * M - 4) as string[]
          ensure(parts.length * 4 + 1); font(8.5); color(TEXT)
          doc.text(parts, M + 2, y + 3); y += parts.length * 4 + 1.5
        }
        y += 3
      } else {
        if (b.title) { ensure(16); fill(STRONG.blue); doc.rect(M, y, W - 2 * M, 7, 'F'); color('FFFFFF'); font(9, 'bold'); doc.text(pdfStr(b.title.toUpperCase()), M + 2.5, y + 4.8); y += 7 }
        const head: any[][] = []
        if (b.groups) head.push(b.groups.map(([label, span, tone]) => ({ content: pdfStr(label), colSpan: span, styles: { halign: 'center', fillColor: rgb(tone ? STRONG[tone] : NAVY) } })))
        head.push(b.cols.map((c, i) => ({ content: pdfStr(c.header.toUpperCase()), styles: { halign: 'center', fillColor: rgb(b.headTones?.[i] ? STRONG[b.headTones[i]!] : HEAD) } })))
        const body = b.rows.map((row, ri) => b.cols.map((c, i) => {
          const tone = b.tones?.[ri]?.[i]
          return { content: pdfStr(row[i]), styles: { halign: c.align ?? (isNum(row[i]) ? 'right' : 'left'),
            ...(tone ? { fillColor: rgb(TONES[tone][0]), textColor: rgb(TONES[tone][1]), fontStyle: 'bold' as const } : {}) } }
        }))
        if (!body.length) body.push([{ content: 'Sin registros', colSpan: b.cols.length, styles: { halign: 'center', fontStyle: 'italic', textColor: rgb(MUTED) } } as any])
        const foot = b.total ? [b.cols.map((c, i) => ({ content: pdfStr(b.total![i]), styles: { halign: c.align ?? (isNum(b.total![i]) ? 'right' : 'left') } }))] : undefined
        // anchos proporcionales a los del Excel
        const ws = b.cols.map((c, i) => c.width ?? Math.min(40, Math.max(pdfStr(c.header).length, ...b.rows.map(r => pdfStr(r[i]).length)) + 3))
        const sum = ws.reduce((a, x) => a + x, 0), avail = W - 2 * M
        autoTable(doc, {
          startY: y, head, body, foot, theme: 'grid', margin: { left: M, right: M, top: 28, bottom: 13 },
          styles: { font: 'helvetica', fontSize: b.cols.length > 9 ? 7 : 8, cellPadding: 1.6, textColor: rgb(TEXT), lineColor: rgb(LINE), lineWidth: 0.15, overflow: 'linebreak', valign: 'middle' },
          headStyles: { textColor: [255, 255, 255], fontStyle: 'bold', fontSize: b.cols.length > 9 ? 7 : 7.8, valign: 'middle' },
          footStyles: { fillColor: rgb('DCE6F2'), textColor: rgb(NAVY_D), fontStyle: 'bold' },
          alternateRowStyles: { fillColor: rgb(ZEBRA) },
          columnStyles: Object.fromEntries(ws.map((w, i) => [i, { cellWidth: sum > 0 ? (w / sum) * avail : 'auto' }])),
          showHead: 'everyPage',
          didDrawPage: () => header(sec),
        })
        y = (doc as any).lastAutoTable.finalY + 6
      }
    }
  })

  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); font(7); color(MUTED)
    doc.text(pdfStr(`ProviControl · ${rep.title}`), M, H - 5)
    doc.text(`Página ${p} de ${pages}`, W - M, H - 5, { align: 'right' })
  }
  return doc
}

export async function downloadPdf(rep: Report) {
  (await buildPdf(rep)).save(rep.file + '.pdf')
}

/** Muestra el resultado de una exportación en el toast. */
export const notifyReport = (kind: 'Excel' | 'PDF', p: Promise<unknown>, toast: (m: string) => void) =>
  p.then(() => toast(`${kind} exportado.`), e => { console.error(e); toast(`No se pudo generar el ${kind}. Revise su conexión e intente de nuevo.`) })
