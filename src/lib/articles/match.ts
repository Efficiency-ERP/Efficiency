import type { Article } from "@/types/database"

// Each organization keeps its own catalogue, so when one books a sister
// organization's interco invoice, every line has to be tied to one of its own
// articles. These are suggestions for a person to verify, never applied blind.

export type MatchReason = "linked" | "code" | "similar"

export type ArticleMatch = { article: Article; score: number; reason: MatchReason }

// At or above this a suggestion is preselected; below it the line starts
// empty and is flagged, so a weak guess never moves stock by default.
export const CONFIDENT_MATCH = 0.6

type SourceArticle = Pick<Article, "code" | "designation" | "unit" | "type">

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

// ALPHA-EAU-150 and BETA-EAU-150 are the same product filed under each
// organization's own prefix.
function codeWithoutPrefix(code: string): string {
  const parts = normalize(code).split(" ")
  return parts.length > 1 ? parts.slice(1).join(" ") : parts[0]
}

function dice<T>(a: T[], b: T[]): number {
  if (a.length === 0 || b.length === 0) return 0
  const counts = new Map<T, number>()
  for (const x of a) counts.set(x, (counts.get(x) || 0) + 1)
  let shared = 0
  for (const y of b) {
    const n = counts.get(y) || 0
    if (n > 0) {
      shared++
      counts.set(y, n - 1)
    }
  }
  return (2 * shared) / (a.length + b.length)
}

function trigrams(text: string): string[] {
  const padded = `  ${text} `
  const grams: string[] = []
  for (let i = 0; i < padded.length - 2; i++) grams.push(padded.slice(i, i + 3))
  return grams
}

// 0..1: word overlap catches reordered names ("Eau minérale 1.5L" /
// "1.5L eau minerale"), trigrams catch spelling variants and abbreviations.
export function designationSimilarity(a: string, b: string): number {
  const na = normalize(a)
  const nb = normalize(b)
  if (!na || !nb) return 0
  if (na === nb) return 1
  return 0.5 * dice(na.split(" "), nb.split(" ")) + 0.5 * dice(trigrams(na), trigrams(nb))
}

function score(source: SourceArticle, candidate: Article): ArticleMatch {
  if (normalize(source.code) === normalize(candidate.code)) return { article: candidate, score: 0.98, reason: "code" }
  const sourceSuffix = codeWithoutPrefix(source.code)
  if (sourceSuffix && sourceSuffix === codeWithoutPrefix(candidate.code)) return { article: candidate, score: 0.9, reason: "code" }

  let value = 0.8 * designationSimilarity(source.designation, candidate.designation)
  if (source.unit && candidate.unit && normalize(source.unit) === normalize(candidate.unit)) value += 0.1
  if (source.type === candidate.type) value += 0.1
  else value *= 0.5
  return { article: candidate, score: Math.min(value, 0.89), reason: "similar" }
}

// Best first. A remembered link always leads: it is a match someone already
// verified. Candidates are the receiving organization's active articles.
export function suggestArticleMatches(
  source: SourceArticle,
  candidates: Article[],
  linkedArticleId?: string | null
): ArticleMatch[] {
  return candidates
    .map((candidate) =>
      candidate.id === linkedArticleId ? { article: candidate, score: 1, reason: "linked" as const } : score(source, candidate)
    )
    .sort((a, b) => b.score - a.score)
}
