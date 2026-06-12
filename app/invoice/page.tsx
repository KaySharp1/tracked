'use client'

import { useState, useRef, useCallback, useEffect } from 'react'
import {
  Receipt, Plus, Trash2, Download, FileImage, FileText,
  RefreshCw, ChevronDown, Check, AlertTriangle,
} from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────

interface LineItem { id: string; description: string; note: string; qty: number; price: number }

interface InvoiceData {
  companyName: string
  invoiceNumber: string
  dueTerms: string
  issuedDate: string
  fromName: string
  fromDetails: string
  billToName: string
  billToDetails: string
  currency: 'USD' | 'EUR' | 'GBP' | 'RON'
  taxRate: number
  items: LineItem[]
  notes: string
  status: 'unpaid' | 'paid' | 'overdue'
}

// ─── Constants ────────────────────────────────────────────────────────────────

const SYM: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', RON: '' }
const TODAY = new Date().toISOString().split('T')[0]
const STORAGE_KEY = 'trackify_invoice_draft'

function newItem(): LineItem {
  return { id: String(Date.now() + Math.random()), description: '', note: '', qty: 1, price: 0 }
}

const DEFAULTS: InvoiceData = {
  companyName: '', invoiceNumber: '001', dueTerms: 'Due Upon Receipt',
  issuedDate: TODAY, fromName: '', fromDetails: '', billToName: '', billToDetails: '',
  currency: 'USD', taxRate: 0, items: [newItem()], notes: '', status: 'unpaid',
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function esc(s: string) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
}

function fmtAmt(n: number, currency: string) {
  const s = n.toFixed(2)
  return currency === 'RON' ? `${s} lei` : `${SYM[currency] || '$'}${s}`
}

function fmtDate(iso: string) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

// ─── Standalone invoice HTML (used for PDF + JPEG export) ────────────────────

function buildInvoiceHtml(d: InvoiceData): string {
  const subtotal = d.items.reduce((s, i) => s + i.qty * i.price, 0)
  const tax      = d.taxRate > 0 ? subtotal * (d.taxRate / 100) : 0
  const total    = subtotal + tax
  const fa       = (n: number) => fmtAmt(n, d.currency)

  const itemRows = d.items.map(it => `
    <tr>
      <td><div class="desc">${esc(it.description)}</div>${it.note ? `<div class="note">${esc(it.note)}</div>` : ''}</td>
      <td class="r">${it.qty}</td>
      <td class="r">${fa(it.price)}</td>
      <td class="r">${fa(it.qty * it.price)}</td>
    </tr>`).join('')

  const taxRow = d.taxRate > 0 ? `
    <tr class="sub"><td class="rl">Subtotal</td><td class="rv">${fa(subtotal)}</td></tr>
    <tr class="sub"><td class="rl">Tax (${d.taxRate}%)</td><td class="rv">${fa(tax)}</td></tr>` : ''

  const statusBadge = d.status === 'paid'
    ? '<span class="badge paid">✓ Paid</span>'
    : d.status === 'overdue'
    ? '<span class="badge overdue">⚠ Overdue</span>'
    : '<span class="badge unpaid">◌ Unpaid</span>'

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,sans-serif;font-size:14px;color:#111;background:#fff;padding:60px;max-width:860px}
.hdr{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:48px}
.co{font-size:22px;font-weight:700}
.inv-title{text-align:right}
.inv-title h1{font-size:34px;font-weight:800;letter-spacing:2px}
.inv-title p{color:#888;margin-top:5px;font-size:13px}
.parties{display:flex;gap:80px;margin-bottom:40px}
.party label{font-size:10px;font-weight:700;letter-spacing:1.5px;color:#888;text-transform:uppercase;display:block;margin-bottom:7px}
.party .pname{font-size:15px;font-weight:700}
.party .pdet{margin-top:4px;color:#555;font-size:13px;white-space:pre-wrap;line-height:1.7}
table{width:100%;border-collapse:collapse}
th{background:#f5f5f5;padding:10px 14px;text-align:left;font-size:12px;font-weight:700;border:1px solid #ddd;letter-spacing:.3px}
th.r{text-align:right;white-space:nowrap}
td{padding:12px 14px;border:1px solid #ddd;vertical-align:top;font-size:13px}
td.r{text-align:right;white-space:nowrap}
.desc{font-weight:600}
.note{color:#888;font-size:12px;margin-top:3px}
.totals{display:flex;justify-content:flex-end;margin-top:0}
.ttbl{border-collapse:collapse}
.ttbl td{padding:9px 14px;border:1px solid #ddd;font-size:13px}
.rl{text-align:right;background:#f5f5f5;font-weight:700;white-space:nowrap}
.rv{text-align:right;min-width:130px;font-weight:700;font-size:15px}
.sub td{font-size:12px;color:#666;font-weight:400}
.sub .rl{font-weight:400}
.sub .rv{font-size:13px}
.badge-wrap{text-align:right;padding:6px 14px 0 0}
.badge{display:inline-block;padding:6px 16px;border:1px solid #ccc;border-radius:4px;font-size:13px;font-weight:500}
.paid{border-color:#ccc;color:#222}
.unpaid{border-color:#e67e22;color:#e67e22}
.overdue{border-color:#c0392b;color:#c0392b}
.notes-sec{margin-top:52px}
.nlabel{font-size:10px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;margin-bottom:10px}
.ntext{font-size:13px;color:#333;white-space:pre-wrap;line-height:1.9}
</style></head><body>
<div class="hdr">
  <div class="co">${esc(d.companyName)}</div>
  <div class="inv-title">
    <h1>INVOICE</h1>
    <p>#${esc(d.invoiceNumber)}</p>
    <p>${esc(d.dueTerms)}</p>
    <p>Issued ${esc(fmtDate(d.issuedDate))}</p>
  </div>
</div>
<div class="parties">
  <div class="party"><label>From</label><div class="pname">${esc(d.fromName)}</div>${d.fromDetails ? `<div class="pdet">${esc(d.fromDetails)}</div>` : ''}</div>
  <div class="party"><label>Bill To</label><div class="pname">${esc(d.billToName)}</div>${d.billToDetails ? `<div class="pdet">${esc(d.billToDetails)}</div>` : ''}</div>
</div>
<table>
  <thead><tr><th>Description</th><th class="r">QTY</th><th class="r">Price, ${d.currency}</th><th class="r">Amount, ${d.currency}</th></tr></thead>
  <tbody>${itemRows}</tbody>
</table></div>
<div class="totals"><table class="ttbl">
  ${taxRow}
  <tr><td class="rl">Total</td><td class="rv">${fa(total)}</td></tr>
</table></div></div>
<div class="badge-wrap">${statusBadge}</div>
${d.notes ? `<div class="notes-sec"><div class="nlabel">Notes &amp; Payment Instructions</div><div class="ntext">${esc(d.notes)}</div></div>` : ''}
</body></html>`
}

// ─── Word (.docx) export via JSZip ────────────────────────────────────────────

async function exportDocx(d: InvoiceData): Promise<void> {
  const JSZip = (await import('jszip')).default
  const zip   = new JSZip()
  const subtotal = d.items.reduce((s, i) => s + i.qty * i.price, 0)
  const tax      = d.taxRate > 0 ? subtotal * (d.taxRate / 100) : 0
  const total    = subtotal + tax
  const fa       = (n: number) => fmtAmt(n, d.currency)
  const ex       = (s: string) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')

  const para = (text: string, opts?: { bold?: boolean; size?: number; color?: string; align?: string }) =>
    `<w:p>${opts?.align ? `<w:pPr><w:jc w:val="${opts.align}"/></w:pPr>` : ''}<w:r>${
      (opts?.bold || opts?.size || opts?.color)
        ? `<w:rPr>${opts.bold ? '<w:b/>' : ''}${opts.size ? `<w:sz w:val="${opts.size}"/>` : ''}${opts.color ? `<w:color w:val="${opts.color}"/>` : ''}</w:rPr>`
        : ''
    }<w:t xml:space="preserve">${ex(text)}</w:t></w:r></w:p>`

  const itemRows = d.items.map(it => `
    <w:tr>
      <w:tc><w:tcPr><w:tcW w:w="5500" w:type="dxa"/></w:tcPr>
        <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>
          <w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${ex(it.description)}</w:t></w:r>
          ${it.note ? `<w:r><w:rPr><w:color w:val="999999"/></w:rPr><w:br/><w:t xml:space="preserve">${ex(it.note)}</w:t></w:r>` : ''}
        </w:p>
      </w:tc>
      <w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:t>${it.qty}</w:t></w:r></w:p>
      </w:tc>
      <w:tc><w:tcPr><w:tcW w:w="1400" w:type="dxa"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:t>${ex(fa(it.price))}</w:t></w:r></w:p>
      </w:tc>
      <w:tc><w:tcPr><w:tcW w:w="1400" w:type="dxa"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:t>${ex(fa(it.qty * it.price))}</w:t></w:r></w:p>
      </w:tc>
    </w:tr>`).join('')

  const tblBorder = `<w:tblBorders><w:top w:val="single" w:sz="4" w:color="DDDDDD"/><w:left w:val="single" w:sz="4" w:color="DDDDDD"/><w:bottom w:val="single" w:sz="4" w:color="DDDDDD"/><w:right w:val="single" w:sz="4" w:color="DDDDDD"/><w:insideH w:val="single" w:sz="4" w:color="DDDDDD"/><w:insideV w:val="single" w:sz="4" w:color="DDDDDD"/></w:tblBorders>`
  const noBorder  = `<w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders>`

  const docXml = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>
  <w:tbl><w:tblPr><w:tblW w:w="10000" w:type="dxa"/>${noBorder}</w:tblPr>
    <w:tr>
      <w:tc><w:tcPr><w:tcW w:w="5000" w:type="dxa"/></w:tcPr>
        ${para(d.companyName, { bold: true, size: 36 })}
      </w:tc>
      <w:tc><w:tcPr><w:tcW w:w="5000" w:type="dxa"/></w:tcPr>
        ${para('INVOICE', { bold: true, size: 52, align: 'right' })}
        ${para('#' + d.invoiceNumber, { color: '888888', align: 'right' })}
        ${para(d.dueTerms, { color: '888888', align: 'right' })}
        ${para('Issued ' + fmtDate(d.issuedDate), { color: '888888', align: 'right' })}
      </w:tc>
    </w:tr>
  </w:tbl>
  <w:p><w:pPr><w:spacing w:before="300"/></w:pPr></w:p>
  <w:tbl><w:tblPr><w:tblW w:w="10000" w:type="dxa"/>${noBorder}</w:tblPr>
    <w:tr>
      <w:tc><w:tcPr><w:tcW w:w="5000" w:type="dxa"/></w:tcPr>
        ${para('FROM', { color: '888888', size: 18 })}
        ${para(d.fromName, { bold: true })}
        ${d.fromDetails ? para(d.fromDetails, { color: '555555' }) : ''}
      </w:tc>
      <w:tc><w:tcPr><w:tcW w:w="5000" w:type="dxa"/></w:tcPr>
        ${para('BILL TO', { color: '888888', size: 18 })}
        ${para(d.billToName, { bold: true })}
        ${d.billToDetails ? para(d.billToDetails, { color: '555555' }) : ''}
      </w:tc>
    </w:tr>
  </w:tbl>
  <w:p><w:pPr><w:spacing w:before="300"/></w:pPr></w:p>
  <w:tbl><w:tblPr><w:tblW w:w="10000" w:type="dxa"/>${tblBorder}</w:tblPr>
    <w:tr>
      <w:tc><w:tcPr><w:tcW w:w="5500" w:type="dxa"/><w:shd w:val="clear" w:fill="F5F5F5"/></w:tcPr>
        <w:p><w:pPr><w:spacing w:before="80" w:after="80"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Description</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/><w:shd w:val="clear" w:fill="F5F5F5"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="80" w:after="80"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>QTY</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="1400" w:type="dxa"/><w:shd w:val="clear" w:fill="F5F5F5"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="80" w:after="80"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Price, ${d.currency}</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="1400" w:type="dxa"/><w:shd w:val="clear" w:fill="F5F5F5"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="80" w:after="80"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Amount, ${d.currency}</w:t></w:r></w:p></w:tc>
    </w:tr>
    ${itemRows}
  </w:tbl>
  <w:p><w:pPr><w:spacing w:before="160"/></w:pPr></w:p>
  <w:tbl><w:tblPr><w:tblW w:w="3200" w:type="dxa"/><w:jc w:val="right"/>${tblBorder}</w:tblPr>
    ${d.taxRate > 0 ? `
    <w:tr>
      <w:tc><w:tcPr><w:tcW w:w="1600" w:type="dxa"/><w:shd w:val="clear" w:fill="F5F5F5"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:color w:val="666666"/></w:rPr><w:t>Subtotal</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="1600" w:type="dxa"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:color w:val="666666"/></w:rPr><w:t>${ex(fa(subtotal))}</w:t></w:r></w:p></w:tc>
    </w:tr>
    <w:tr>
      <w:tc><w:tcPr><w:tcW w:w="1600" w:type="dxa"/><w:shd w:val="clear" w:fill="F5F5F5"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:color w:val="666666"/></w:rPr><w:t>Tax (${d.taxRate}%)</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="1600" w:type="dxa"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:color w:val="666666"/></w:rPr><w:t>${ex(fa(tax))}</w:t></w:r></w:p></w:tc>
    </w:tr>` : ''}
    <w:tr>
      <w:tc><w:tcPr><w:tcW w:w="1600" w:type="dxa"/><w:shd w:val="clear" w:fill="F5F5F5"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Total</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="1600" w:type="dxa"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t>${ex(fa(total))}</w:t></w:r></w:p></w:tc>
    </w:tr>
  </w:tbl>
  ${d.notes ? `<w:p><w:pPr><w:spacing w:before="600"/></w:pPr></w:p>
  ${para('NOTES & PAYMENT INSTRUCTIONS', { bold: true, size: 18 })}
  ${para(d.notes)}` : ''}
  <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
</w:body></w:document>`

  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`)
  zip.folder('_rels')!.file('.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`)
  zip.folder('word')!.file('document.xml', docXml)
  zip.folder('word')!.file('styles.xml', `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`)
  zip.folder('word/_rels')!.file('document.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`)

  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
  triggerDownload(blob, `invoice_${d.invoiceNumber}.docx`)
}

// ─── Download helpers ─────────────────────────────────────────────────────────

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a   = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  URL.revokeObjectURL(url)
}

declare global {
  interface Window {
    electronAPI?: {
      isElectron?: boolean
      showSaveDialog?: (opts: object) => Promise<{ canceled: boolean; filePath?: string }>
      showOpenDialog?: (opts: object) => Promise<{ canceled: boolean; filePaths: string[] }>
      exportInvoicePdf?: (html: string, savePath: string) => Promise<{ ok: boolean; error?: string }>
      exportInvoiceJpeg?: (html: string, savePath: string) => Promise<{ ok: boolean; error?: string }>
      saveFileWithMtime?: (filePath: string, buffer: ArrayBuffer, mtime: number) => Promise<{ ok: boolean }>
    }
  }
}

async function exportPdf(d: InvoiceData) {
  const html = buildInvoiceHtml(d)
  const api  = typeof window !== 'undefined' ? window.electronAPI : undefined
  if (api?.isElectron && api.showSaveDialog && api.exportInvoicePdf) {
    const res = await api.showSaveDialog({ defaultPath: `invoice_${d.invoiceNumber}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
    if (!res.canceled && res.filePath) {
      await api.exportInvoicePdf(html, res.filePath)
    }
    return
  }
  // Browser fallback: open print dialog via hidden iframe
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(iframe)
  iframe.contentDocument!.open()
  iframe.contentDocument!.write(html)
  iframe.contentDocument!.close()
  iframe.contentWindow!.focus()
  setTimeout(() => { iframe.contentWindow!.print(); document.body.removeChild(iframe) }, 500)
}

async function exportJpeg(d: InvoiceData) {
  const html = buildInvoiceHtml(d)
  const api  = typeof window !== 'undefined' ? window.electronAPI : undefined
  if (api?.isElectron && api.showSaveDialog && api.exportInvoiceJpeg) {
    const res = await api.showSaveDialog({ defaultPath: `invoice_${d.invoiceNumber}.jpg`, filters: [{ name: 'JPEG Image', extensions: ['jpg'] }] })
    if (!res.canceled && res.filePath) {
      await api.exportInvoiceJpeg(html, res.filePath)
    }
    return
  }
  // Browser fallback: download as HTML with instructions
  const blob = new Blob([html], { type: 'text/html' })
  triggerDownload(blob, `invoice_${d.invoiceNumber}.html`)
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function InvoicePage() {
  const [data, setData]       = useState<InvoiceData>({ ...DEFAULTS, items: [newItem()] })
  const [exporting, setExporting] = useState<'pdf' | 'jpg' | 'docx' | null>(null)
  const [saved, setSaved]     = useState(false)

  // Load draft from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) setData(JSON.parse(raw) as InvoiceData)
    } catch {}
  }, [])

  const set = useCallback(<K extends keyof InvoiceData>(k: K, v: InvoiceData[K]) => {
    setData(prev => {
      const next = { ...prev, [k]: v }
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch {}
      return next
    })
  }, [])

  const setItem = useCallback((id: string, k: keyof LineItem, v: string | number) => {
    setData(prev => {
      const items = prev.items.map(it => it.id === id ? { ...it, [k]: v } : it)
      const next  = { ...prev, items }
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch {}
      return next
    })
  }, [])

  const addItem    = () => set('items', [...data.items, newItem()])
  const removeItem = (id: string) => set('items', data.items.filter(i => i.id !== id))

  const handleExport = async (type: 'pdf' | 'jpg' | 'docx') => {
    setExporting(type)
    try {
      if (type === 'pdf')  await exportPdf(data)
      if (type === 'jpg')  await exportJpeg(data)
      if (type === 'docx') await exportDocx(data)
    } finally {
      setExporting(null)
    }
  }

  const handleReset = () => {
    const fresh = { ...DEFAULTS, items: [newItem()] }
    setData(fresh)
    try { localStorage.removeItem(STORAGE_KEY) } catch {}
  }

  // Calculated totals
  const subtotal = data.items.reduce((s, i) => s + i.qty * i.price, 0)
  const tax      = data.taxRate > 0 ? subtotal * (data.taxRate / 100) : 0
  const total    = subtotal + tax

  const ic = 'w-full px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] text-white rounded-xl text-sm focus:outline-none focus:border-purple-600 placeholder-gray-700'
  const lbl = 'text-xs text-gray-500 mb-1.5 block'

  return (
    
      <main className="p-6">

        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 flex items-center justify-center shrink-0">
              <Receipt size={18} className="text-purple-400" />
            </div>
            <div>
              <h1 className="text-xl md:text-2xl font-bold text-white">Invoice Creator</h1>
              <p className="text-gray-500 text-sm mt-0.5">Create and export professional invoices</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={handleReset}
              className="flex items-center gap-2 px-3 py-2.5 bg-[#0f1117] border border-[#1a1d2e] text-gray-400 hover:text-white rounded-xl text-sm transition-colors">
              <RefreshCw size={13} />
              Reset
            </button>
            <button onClick={() => handleExport('docx')} disabled={!!exporting}
              className="flex items-center gap-2 px-4 py-2.5 bg-[#0f1117] border border-[#1a1d2e] text-gray-300 hover:text-white rounded-xl text-sm transition-colors disabled:opacity-40">
              {exporting === 'docx' ? <span className="w-3.5 h-3.5 border border-t-white border-white/20 rounded-full animate-spin" /> : <FileText size={14} />}
              Word
            </button>
            <button onClick={() => handleExport('jpg')} disabled={!!exporting}
              className="flex items-center gap-2 px-4 py-2.5 bg-[#0f1117] border border-[#1a1d2e] text-gray-300 hover:text-white rounded-xl text-sm transition-colors disabled:opacity-40">
              {exporting === 'jpg' ? <span className="w-3.5 h-3.5 border border-t-white border-white/20 rounded-full animate-spin" /> : <FileImage size={14} />}
              JPEG
            </button>
            <button onClick={() => handleExport('pdf')} disabled={!!exporting}
              className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl text-sm transition-colors disabled:opacity-40">
              {exporting === 'pdf' ? <span className="w-3.5 h-3.5 border border-t-white border-white/20 rounded-full animate-spin" /> : <Download size={14} />}
              Export PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">

          {/* ── Editor (left) ──────────────────────────────────────────────── */}
          <div className="lg:col-span-2 space-y-4">

            {/* Invoice metadata */}
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-5 space-y-4">
              <p className="text-xs font-semibold uppercase tracking-widest text-gray-600">Invoice Details</p>
              <div>
                <label className={lbl}>Business / Company Name</label>
                <input className={ic} value={data.companyName} onChange={e => set('companyName', e.target.value)} placeholder="Your Company Name" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={lbl}>Invoice #</label>
                  <input className={ic} value={data.invoiceNumber} onChange={e => set('invoiceNumber', e.target.value)} placeholder="001" />
                </div>
                <div>
                  <label className={lbl}>Issued Date</label>
                  <input type="date" className={ic} value={data.issuedDate} onChange={e => set('issuedDate', e.target.value)} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={lbl}>Payment Terms</label>
                  <select className={ic} value={data.dueTerms} onChange={e => set('dueTerms', e.target.value)}>
                    {['Due Upon Receipt','Net 15','Net 30','Net 60'].map(t => <option key={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className={lbl}>Currency</label>
                  <select className={ic} value={data.currency} onChange={e => set('currency', e.target.value as InvoiceData['currency'])}>
                    {(['USD','EUR','GBP','RON'] as const).map(c => <option key={c}>{c}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={lbl}>Tax Rate % <span className="text-gray-700">(0 = nontaxable)</span></label>
                  <input type="number" className={ic} value={data.taxRate} onChange={e => set('taxRate', Number(e.target.value))} min={0} max={100} step={1} />
                </div>
                <div>
                  <label className={lbl}>Status</label>
                  <select className={ic} value={data.status} onChange={e => set('status', e.target.value as InvoiceData['status'])}>
                    <option value="unpaid">Unpaid</option>
                    <option value="paid">Paid</option>
                    <option value="overdue">Overdue</option>
                  </select>
                </div>
              </div>
            </div>

            {/* From / Bill To */}
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-5 space-y-4">
              <p className="text-xs font-semibold uppercase tracking-widest text-gray-600">Parties</p>
              <div>
                <label className={lbl}>From — Name</label>
                <input className={ic} value={data.fromName} onChange={e => set('fromName', e.target.value)} placeholder="Your name or entity" />
              </div>
              <div>
                <label className={lbl}>From — Address / Details <span className="text-gray-700">(optional)</span></label>
                <textarea className={ic + ' resize-none'} rows={2} value={data.fromDetails} onChange={e => set('fromDetails', e.target.value)} placeholder="Street, city, CNP…" />
              </div>
              <div>
                <label className={lbl}>Bill To — Name</label>
                <input className={ic} value={data.billToName} onChange={e => set('billToName', e.target.value)} placeholder="Client name or company" />
              </div>
              <div>
                <label className={lbl}>Bill To — Address / Details <span className="text-gray-700">(optional)</span></label>
                <textarea className={ic + ' resize-none'} rows={2} value={data.billToDetails} onChange={e => set('billToDetails', e.target.value)} placeholder="Client address…" />
              </div>
            </div>

            {/* Line Items */}
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-5 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-widest text-gray-600">Line Items</p>
              {data.items.map((item, idx) => (
                <div key={item.id} className="bg-[#0a0c12] border border-[#1a1d2e] rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-gray-600 text-xs">Item {idx + 1}</span>
                    {data.items.length > 1 && (
                      <button onClick={() => removeItem(item.id)} className="text-gray-700 hover:text-red-400 transition-colors">
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                  <input className={ic} value={item.description} onChange={e => setItem(item.id, 'description', e.target.value)} placeholder="Description (bold)" />
                  <input className={ic} value={item.note} onChange={e => setItem(item.id, 'note', e.target.value)} placeholder="Note below description (optional)" />
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={lbl}>QTY</label>
                      <input type="number" className={ic} value={item.qty} onChange={e => setItem(item.id, 'qty', Math.max(0, Number(e.target.value)))} min={0} step={1} />
                    </div>
                    <div>
                      <label className={lbl}>Price ({data.currency})</label>
                      <input type="number" className={ic} value={item.price} onChange={e => setItem(item.id, 'price', Math.max(0, Number(e.target.value)))} min={0} step={0.01} />
                    </div>
                  </div>
                </div>
              ))}
              <button onClick={addItem}
                className="w-full flex items-center justify-center gap-2 py-2 border border-dashed border-[#2a2d3e] text-gray-500 hover:text-white hover:border-[#3a3d4e] rounded-xl text-sm transition-colors">
                <Plus size={13} />Add Item
              </button>
            </div>

            {/* Notes */}
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-5">
              <label className={lbl}>Notes & Payment Instructions <span className="text-gray-700">(optional)</span></label>
              <textarea className={ic + ' resize-none'} rows={4} value={data.notes} onChange={e => set('notes', e.target.value)}
                placeholder={'CNP: ...\nPayment via USDC: 0x...\nBank: ...'} />
            </div>
          </div>

          {/* ── Preview (right) ────────────────────────────────────────────── */}
          <div className="lg:col-span-3 lg:sticky lg:top-6">
            <div className="bg-white rounded-2xl shadow-2xl p-[52px] text-[#111] font-sans" style={{ fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,sans-serif" }}>

              {/* Header */}
              <div className="flex items-start justify-between mb-12">
                <div className="text-[22px] font-bold text-[#111]">{data.companyName || <span className="text-gray-300">Company Name</span>}</div>
                <div className="text-right">
                  <div className="text-[34px] font-black tracking-[3px] leading-none">INVOICE</div>
                  <div className="text-gray-400 text-[13px] mt-2">#{data.invoiceNumber}</div>
                  <div className="text-gray-400 text-[13px]">{data.dueTerms}</div>
                  <div className="text-gray-400 text-[13px]">Issued {fmtDate(data.issuedDate)}</div>
                </div>
              </div>

              {/* From / Bill To */}
              <div className="flex gap-20 mb-10">
                <div>
                  <div className="text-[10px] font-bold tracking-[1.5px] text-gray-400 uppercase mb-1.5">From</div>
                  <div className="font-bold text-[15px]">{data.fromName || <span className="text-gray-300 font-normal">—</span>}</div>
                  {data.fromDetails && <div className="text-gray-500 text-[13px] mt-1 whitespace-pre-wrap leading-[1.7]">{data.fromDetails}</div>}
                </div>
                <div>
                  <div className="text-[10px] font-bold tracking-[1.5px] text-gray-400 uppercase mb-1.5">Bill To</div>
                  <div className="font-bold text-[15px]">{data.billToName || <span className="text-gray-300 font-normal">—</span>}</div>
                  {data.billToDetails && <div className="text-gray-500 text-[13px] mt-1 whitespace-pre-wrap leading-[1.7]">{data.billToDetails}</div>}
                </div>
              </div>

              {/* Table */}
              <div className="overflow-x-auto"><table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr>
                    <th className="bg-[#f5f5f5] border border-[#ddd] px-3.5 py-2.5 text-left font-semibold text-[12px]">Description</th>
                    <th className="bg-[#f5f5f5] border border-[#ddd] px-3.5 py-2.5 text-right font-semibold text-[12px] w-14">QTY</th>
                    <th className="bg-[#f5f5f5] border border-[#ddd] px-3.5 py-2.5 text-right font-semibold text-[12px] whitespace-nowrap">Price, {data.currency}</th>
                    <th className="bg-[#f5f5f5] border border-[#ddd] px-3.5 py-2.5 text-right font-semibold text-[12px] whitespace-nowrap">Amount, {data.currency}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map(item => (
                    <tr key={item.id}>
                      <td className="border border-[#ddd] px-3.5 py-3 align-top">
                        <div className="font-semibold">{item.description || <span className="text-gray-300 font-normal">Description</span>}</div>
                        {item.note && <div className="text-gray-400 text-[12px] mt-0.5">{item.note}</div>}
                      </td>
                      <td className="border border-[#ddd] px-3.5 py-3 text-right align-top">{item.qty}</td>
                      <td className="border border-[#ddd] px-3.5 py-3 text-right align-top whitespace-nowrap">{fmtAmt(item.price, data.currency)}</td>
                      <td className="border border-[#ddd] px-3.5 py-3 text-right align-top whitespace-nowrap">{fmtAmt(item.qty * item.price, data.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>

              {/* Totals */}
              <div className="flex justify-end mt-0">
                <table className="border-collapse text-[13px]">
                  <tbody>
                    {data.taxRate > 0 && <>
                      <tr>
                        <td className="border border-[#ddd] bg-[#f5f5f5] px-3.5 py-2 text-right text-gray-500 font-normal">Subtotal</td>
                        <td className="border border-[#ddd] px-3.5 py-2 text-right text-gray-500 min-w-[120px]">{fmtAmt(subtotal, data.currency)}</td>
                      </tr>
                      <tr>
                        <td className="border border-[#ddd] bg-[#f5f5f5] px-3.5 py-2 text-right text-gray-500 font-normal">Tax ({data.taxRate}%)</td>
                        <td className="border border-[#ddd] px-3.5 py-2 text-right text-gray-500">{fmtAmt(tax, data.currency)}</td>
                      </tr>
                    </>}
                    <tr>
                      <td className="border border-[#ddd] bg-[#f5f5f5] px-3.5 py-2.5 text-right font-bold">Total</td>
                      <td className="border border-[#ddd] px-3.5 py-2.5 text-right font-bold text-[16px] min-w-[120px]">{fmtAmt(total, data.currency)}</td>
                    </tr>
                  </tbody>
                </table></div>

              {/* Status badge */}
              <div className="flex justify-end mt-2">
                {data.status === 'paid' && (
                  <span className="flex items-center gap-1.5 px-4 py-1.5 border border-[#ccc] rounded text-[13px]">
                    <Check size={12} /> Paid
                  </span>
                )}
                {data.status === 'unpaid' && (
                  <span className="flex items-center gap-1.5 px-4 py-1.5 border border-orange-400 rounded text-[13px] text-orange-500">
                    Unpaid
                  </span>
                )}
                {data.status === 'overdue' && (
                  <span className="flex items-center gap-1.5 px-4 py-1.5 border border-red-400 rounded text-[13px] text-red-500">
                    <AlertTriangle size={12} /> Overdue
                  </span>
                )}
              </div>

              {/* Notes */}
              {data.notes && (
                <div className="mt-12">
                  <div className="text-[10px] font-bold tracking-[1.5px] uppercase text-[#111] mb-2.5">Notes & Payment Instructions</div>
                  <div className="text-[13px] text-[#333] whitespace-pre-wrap leading-[1.9]">{data.notes}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    
  )
}
