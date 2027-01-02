// Ties the lines of a draft to what was read. Pure: no database calls.
import { HIGH, MEDIUM, type LineDecision, type ReadingResult, type ReadLine, type ReadPick } from "@/lib/ai/reading"

export type PrintedLine = { printedCode: string | null; printedLabel: string | null }

export const printedText = (value: string | null | undefined) => value?.trim() || null

export const inMediumRange = (probability: number) => probability >= MEDIUM && probability < HIGH

export const percent = (probability: number) => `${Math.round(probability * 100)} %`

// The choice to fill in: none below MEDIUM.
export const pickedId = (pick: ReadPick | undefined) => (pick && pick.id && pick.probability >= MEDIUM ? pick.id : null)

// What to offer when the choice was left empty, best first.
export function suggestionsOf(pick: ReadPick): { id: string; probability: number }[] {
  const chosen = pick.id && pick.probability < MEDIUM ? [{ id: pick.id, probability: pick.probability }] : []
  return [...chosen, ...pick.suggestions].slice(0, 3)
}

export type MatchedLine = { index: number; read: ReadLine; decision: LineDecision | null }

// For each line of the draft, the line of the paper it was made from: same code and
// wording, in order (a draft may hold fewer lines than the paper).
export function matchReadingLines(lines: PrintedLine[], reading: ReadingResult): (MatchedLine | null)[] {
  const read = reading.document?.lines ?? []
  const used = new Set<number>()
  return lines.map((l) => {
    if (l.printedCode === null && l.printedLabel === null) return null
    const index = read.findIndex((r, i) => !used.has(i)
      && printedText(r.code) === printedText(l.printedCode) && printedText(r.label) === printedText(l.printedLabel))
    if (index < 0) return null
    used.add(index)
    return { index, read: read[index], decision: reading.lines[index] ?? null }
  })
}

export const plainText = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").trim()

// The closest articles of a list to a wording: shared words, or words starting alike.
export function closestByName<T extends { name: string | null }>(label: string, list: T[], limit = 3): T[] {
  const words = plainText(label).split(" ").filter((w) => w.length > 1)
  if (words.length === 0) return []
  return list
    .map((item) => {
      const other = plainText(item.name ?? "").split(" ").filter((w) => w.length > 1)
      const score = words.reduce((s, w) => s + (other.includes(w) ? 2
        : w.length > 2 && other.some((o) => o.length > 2 && (o.startsWith(w) || w.startsWith(o))) ? 1 : 0), 0)
      return { item, score: score / (words.length + other.length || 1) }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item)
}
