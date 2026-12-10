/*
 * Import from Drive: reads the text of a picked file ON THE USER'S DEVICE (docs/import-design.md). Nothing is sent
 * anywhere: the reading software (Tesseract for photos and scans, PDF.js for PDFs) is served from DocVault's own
 * website (public/ocr, copied by vite.config.ts) and runs in this browser.
 */
import type { Worker } from 'tesseract.js'

export const READ_LIMIT_MB = 20
/** the longest side a photo is read at: enough for an ID card or an A4 page, still quick on a phone */
const MAX_SIDE = 2000
const PREVIEW_SIDE = 160

let ocr: Promise<Worker> | null = null
function ocrWorker(): Promise<Worker> {
  ocr ??= import('tesseract.js').then(({ createWorker, OEM }) =>
    createWorker('eng', OEM.LSTM_ONLY, {
      workerPath: '/ocr/worker.min.js',
      corePath: '/ocr',
      langPath: '/ocr',
      gzip: true,
      workerBlobURL: false,
    }),
  )
  ocr.catch(() => (ocr = null))
  return ocr
}
/** frees the reader's memory when Import is closed */
export async function stopReader() {
  const w = ocr
  ocr = null
  if (w) await (await w.catch(() => null))?.terminate()
}

function canvasOf(width: number, height: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(width))
  c.height = Math.max(1, Math.round(height))
  return c
}
function previewOf(source: CanvasImageSource, width: number, height: number): string | null {
  try {
    const k = Math.min(1, PREVIEW_SIDE / Math.max(width, height))
    const c = canvasOf(width * k, height * k)
    c.getContext('2d')!.drawImage(source, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.7)
  } catch {
    return null
  }
}
async function textOfCanvas(c: HTMLCanvasElement): Promise<string> {
  const { data } = await (await ocrWorker()).recognize(c)
  return data.text ?? ''
}

async function readImage(blob: Blob): Promise<{ text: string; preview: string | null }> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(blob)
  } catch {
    throw new Error('This kind of photo cannot be read in this browser (for example HEIC). Fill in the details yourself.')
  }
  try {
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
    const c = canvasOf(bmp.width * k, bmp.height * k)
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(bmp, 0, 0, c.width, c.height)
    return { text: await textOfCanvas(c), preview: previewOf(bmp, bmp.width, bmp.height) }
  } finally {
    bmp.close()
  }
}

type PdfJs = typeof import('pdfjs-dist')
let pdfjs: Promise<PdfJs> | null = null
function loadPdf(): Promise<PdfJs> {
  pdfjs ??= Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default
    return lib
  })
  pdfjs.catch(() => (pdfjs = null))
  return pdfjs
}

async function readPdf(blob: Blob): Promise<{ text: string; preview: string | null }> {
  const lib = await loadPdf()
  const task = lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), disableFontFace: true, wasmUrl: '/ocr/pdfjs-wasm/' })
  const doc = await task.promise
  try {
    const pages = Math.min(doc.numPages, 3)
    let text = ''
    for (let i = 1; i <= pages; i++) {
      const content = await (await doc.getPage(i)).getTextContent()
      text += `${content.items.map((it) => ('str' in it ? it.str : '')).join(' ')}\n`
    }
    let preview: string | null = null
    const scanned = text.replace(/\s/g, '').length < 40
    // a scan (no text inside): the first two pages are turned into pictures and read like photos
    for (let i = 1; i <= (scanned ? Math.min(doc.numPages, 2) : 1); i++) {
      const page = await doc.getPage(i)
      const base = page.getViewport({ scale: 1 })
      const scale = scanned ? Math.min(3, MAX_SIDE / Math.max(base.width, base.height)) : PREVIEW_SIDE / Math.max(base.width, base.height)
      const viewport = page.getViewport({ scale })
      const c = canvasOf(viewport.width, viewport.height)
      await page.render({ canvas: c, viewport }).promise
      if (i === 1) preview = previewOf(c, c.width, c.height)
      if (scanned) text += `${await textOfCanvas(c)}\n`
    }
    return { text, preview }
  } finally {
    await task.destroy()
  }
}

/** The text in a file (and a small picture of it). Throws a plain-words message when it cannot be read. */
export async function readFile(blob: Blob, mime: string): Promise<{ text: string; preview: string | null }> {
  if (blob.size > READ_LIMIT_MB * 1024 * 1024) throw new Error(`Larger than ${READ_LIMIT_MB} MB, so it was not read. Fill in the details yourself.`)
  const type = (mime || blob.type || '').toLowerCase()
  if (type === 'application/pdf') return readPdf(blob)
  if (type.startsWith('image/')) return readImage(blob)
  throw new Error('Only photos and PDFs can be read. Fill in the details yourself.')
}
