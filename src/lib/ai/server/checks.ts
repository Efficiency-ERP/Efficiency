// Arithmetic and text checks on what was read. Pure.
import { asciiDigits } from "../match"
import type { ReadDocument, ReadingCheck } from "../reading"

// Every value the number-like pieces of a text can stand for: comma or dot as the
// decimal mark, and spaces as thousands separators. Signs are ignored.
export function textNumbers(text: string): number[] {
  const values = new Set<number>()
  const add = (token: string) => {
    for (const [decimal, thousands] of [[",", "."], [".", ","]]) {
      const plain = token.split(thousands).join("").split("'").join("")
      const parts = plain.split(decimal)
      if (parts.length > 2) continue
      const n = Number(parts.join("."))
      if (Number.isFinite(n)) values.add(n)
    }
  }
  const clean = asciiDigits(text).replace(/٫/g, ",").replace(/٬/g, " ")
  for (const row of clean.split(/[\r\n]+/)) {
    const chunks = row.split(/\s+/).map((c) => c.match(/\d+(?:[.,']\d+)*/g) ?? [])
    for (let i = 0; i < chunks.length; i++) {
      chunks[i].forEach(add)
      // "1 234,500": a short group followed by groups of exactly three digits.
      let joined = chunks[i].at(-1)
      if (!joined || !/^\d{1,3}$/.test(joined)) continue
      for (let j = i + 1; j < chunks.length; j++) {
        const next = chunks[j][0]
        if (!next || !/^\d{3}(?!\d)/.test(next)) break
        joined += next
        add(joined)
        if (!/^\d{3}$/.test(next)) break
      }
    }
  }
  return [...values]
}

// pdfText is null when there is no text to compare with (image or scan).
export function runChecks(doc: ReadDocument, pdfText: string | null): ReadingCheck[] {
  const checks: ReadingCheck[] = []

  doc.lines.forEach((l, line) => {
    if (l.quantity === null || l.unit_price === null || l.amount === null) return
    const expected = l.quantity * l.unit_price * (1 - (l.discount_percent ?? 0) / 100)
    if (Math.abs(expected - l.amount) > Math.max(0.002 * Math.abs(l.amount), 0.01)) checks.push({ code: "line_amount", line })
  })

  if (pdfText !== null) {
    const printed = textNumbers(pdfText)
    const check = (line: number | null, field: string, value: number | null) => {
      if (value === null || printed.some((n) => Math.abs(n - Math.abs(value)) < 1e-6)) return
      checks.push({ code: "not_in_text", line, field, value: String(value) })
    }
    doc.lines.forEach((l, i) => {
      check(i, "quantity", l.quantity)
      check(i, "unit_price", l.unit_price)
      check(i, "amount", l.amount)
    })
    check(null, "total_net", doc.total_net)
    check(null, "total_vat", doc.total_vat)
    check(null, "stamp_duty", doc.stamp_duty)
    check(null, "total", doc.total)
  }

  // Only when every line has an amount, and the amounts are without VAT.
  if (doc.total_net !== null && doc.prices_include_vat !== true && doc.lines.length > 0
      && doc.lines.every((l) => l.amount !== null)) {
    const sum = doc.lines.reduce((s, l) => s + (l.amount ?? 0), 0)
    if (Math.abs(sum - doc.total_net) > Math.max(0.05, 0.001 * Math.abs(doc.total_net))) checks.push({ code: "lines_total" })
  }
  return checks
}
