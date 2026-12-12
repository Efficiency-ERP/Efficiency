"use client"

// A4 pagination by measurement. The document is rendered once in a hidden copy that has
// the same width as a sheet's content area; we read the real height of each block
// (full header, compact header, table header, every line, closing block) and split the
// lines into pages here. Nothing is guessed from the text: when the data, the fonts or
// the document change, the measures are taken again.
//
// Markers read in the hidden copy (data-m): "full", "compact", "thead", "tail", and
// "row" on each line, in order.
import { useLayoutEffect, useState, type RefObject } from "react"

const MM = 96 / 25.4                              // CSS pixels per millimetre

export const A4_WIDTH_PX = 210 * MM
export const A4_HEIGHT_PX = 297 * MM
// Content area of a sheet: 297 mm less two 15 mm margins, less 3 mm of slack.
const CONTENT_HEIGHT_PX = (297 - 30 - 3) * MM

export type PageSlice = {
  start: number                                   // first line of the page (index)
  end: number                                     // after the last line
  tail: boolean                                   // closing block (totals, terms, signatures) on this page
}

export type Measures = { full: number; compact: number; thead: number; tail: number; rows: number[] }

export function paginate(m: Measures, available = CONTENT_HEIGHT_PX): PageSlice[] {
  const pages: PageSlice[] = []
  const n = m.rows.length
  let i = 0
  for (;;) {
    const first = pages.length === 0
    let used = (first ? m.full : m.compact) + m.thead
    const start = i
    // At least one line per page, so a very tall line cannot loop forever.
    while (i < n && (i === start || used + m.rows[i] <= available)) used += m.rows[i++]
    if (i < n) { pages.push({ start, end: i, tail: false }); continue }
    if (used + m.tail <= available) { pages.push({ start, end: i, tail: true }); return pages }
    // The closing block does not fit after the last lines: it gets a page of its own.
    pages.push({ start, end: i, tail: false })
    pages.push({ start: i, end: i, tail: true })
    return pages
  }
}

function measure(root: HTMLElement): Measures {
  const h = (name: string) => root.querySelector<HTMLElement>(`[data-m="${name}"]`)?.getBoundingClientRect().height ?? 0
  const rows = [...root.querySelectorAll<HTMLElement>('[data-m="row"]')].map((r) => r.getBoundingClientRect().height)
  return { full: h("full"), compact: h("compact"), thead: h("thead"), tail: h("tail"), rows }
}

export function useA4Pages(measureRef: RefObject<HTMLDivElement | null>, dependency: unknown): PageSlice[] | null {
  const [pages, setPages] = useState<PageSlice[] | null>(null)
  useLayoutEffect(() => {
    const root = measureRef.current
    if (!root) return
    const run = () => setPages(paginate(measure(root)))
    run()
    // Web fonts change text widths: measure again once they are loaded.
    let cancelled = false
    void document.fonts?.ready.then(() => { if (!cancelled) run() })
    return () => { cancelled = true }
  }, [measureRef, dependency])
  return pages
}

// Scale that makes a sheet fit the width of its container (never above 1).
export function useFitScale(containerRef: RefObject<HTMLDivElement | null>): number {
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    const run = () => setScale(Math.min(1, el.clientWidth / A4_WIDTH_PX))
    run()
    const observer = new ResizeObserver(run)
    observer.observe(el)
    return () => observer.disconnect()
  }, [containerRef])
  return scale
}
