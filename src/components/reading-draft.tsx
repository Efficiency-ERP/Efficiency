"use client"

// What a draft made from a reading shows: the doubts on its lines and header, and the
// order or receipt it seems to follow.
import { useEffect, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import type { LineWarning } from "@/components/document-lines-table"
import { MEDIUM, type ReadingResult } from "@/lib/ai/reading"
import { inMediumRange, matchReadingLines, percent, suggestionsOf } from "@/lib/ai/reading-lines"
import type { LineState } from "@/lib/documents/draft"
import { isSupplierPaper } from "@/components/purchase-fields"
import { docHref, documentNumber, money, type DocType } from "@/lib/documents/kinds"
import { organizationName } from "@/lib/labels"
import { getSourceDocument, linkTypeFor, type SourceDocument } from "@/lib/supabase/reading-links"
import { getDocumentReading, resultOf } from "@/lib/supabase/readings"
import type { LinkedDocument } from "@/lib/supabase/documents"
import type { Document, OrganizationArticle, OrganizationWithContact } from "@/types/database"

export function useDraftReading(doc: Document | null): ReadingResult | null {
  const [result, setResult] = useState<ReadingResult | null>(null)
  const id = doc?.origin === "ai" && doc.status === "draft" ? doc.id : null
  useEffect(() => {
    if (!id) return
    let cancelled = false
    getDocumentReading(id)
      .then((r) => { if (!cancelled) setResult(resultOf(r)) })
      .catch(() => { if (!cancelled) setResult(null) })      // the draft works without its marks
    return () => { cancelled = true }
  }, [id])
  return id ? result : null
}

export function readingLineWarnings({ result, type, lines, articles, onArticle, onChoose, onCreate }: {
  result: ReadingResult
  type: DocType
  lines: LineState[]
  articles: OrganizationArticle[]               // those the document accepts
  onArticle: (key: string, articleId: string) => void
  onChoose: (key: string) => void               // a free line becomes an article line
  onCreate: (key: string) => void
}): Record<string, LineWarning[]> {
  const out: Record<string, LineWarning[]> = {}
  const add = (key: string, w: LineWarning) => { (out[key] ??= []).push(w) }
  matchReadingLines(lines, result).forEach((match, i) => {
    if (!match) return
    const line = lines[i]
    const { decision, index } = match
    if (!line.articleId) {
      const nature = decision?.nature?.value
      if (!nature || nature === "goods" || nature === "crate") {
        const suggested = (decision ? suggestionsOf(decision.article) : []).flatMap((s) => {
          const a = articles.find((x) => x.id === s.id)
          return a ? [{ label: `${a.code ?? ""} — ${a.name ?? ""}`, onClick: () => onArticle(line.key, a.id!) }] : []
        })
        add(line.key, {
          text: type.kind === "stock"
            ? "Article non trouvé. Choisissez ou créez l'article, ou retirez la ligne."
            : "Article non trouvé. Vous pouvez aussi garder la ligne en texte.",
          actions: [
            ...suggested,
            ...(line.free ? [{ label: "Choisir un article", onClick: () => onChoose(line.key) }] : []),
            { label: "Créer l'article", onClick: () => onCreate(line.key) },
          ],
        })
      }
    } else if (decision && decision.article.id === line.articleId) {
      const { article, packaging } = decision
      if (inMediumRange(article.probability)) add(line.key, { text: `Article à vérifier (${percent(article.probability)})` })
      if (packaging.by !== "none" && packaging.id === line.packagingId && inMediumRange(packaging.probability)) {
        add(line.key, { text: `Conditionnement à vérifier (${percent(packaging.probability)})` })
      }
    }
    if (result.checks.some((c) => c.code !== "lines_total" && c.line === index)) {
      add(line.key, { text: "Vérifiez les nombres de cette ligne" })
    }
  })
  return out
}

const Banner = ({ children }: { children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-800">{children}</div>
)

// The type and the company of a draft cannot be changed.
const WRONG_DRAFT = "En cas d'erreur, supprimez le brouillon : le fichier revient dans « À classer »."

export function ReadingBanners({ result, type, draftId, currency, total, contactId, parties, organizations, links, busy,
  onContact, onCreateContact, onLink, onUnlink }: {
  result: ReadingResult
  type: DocType
  draftId: string
  currency: string
  total: number | null                   // as saved
  contactId: string
  parties: { id: string; display_name: string }[]
  organizations: OrganizationWithContact[]
  links: LinkedDocument[]
  busy: boolean
  onContact: (id: string) => void
  onCreateContact: () => void
  onLink: (source: SourceDocument) => void
  onUnlink: (source: SourceDocument) => void
}) {
  const [source, setSource] = useState<SourceDocument | null>(null)
  const sourceId = result.source.id && result.source.probability >= MEDIUM && result.source.id !== draftId
    ? result.source.id : null
  useEffect(() => {
    if (!sourceId) return
    let cancelled = false
    getSourceDocument(sourceId)
      .then((d) => { if (!cancelled) setSource(d) })
      .catch(() => { if (!cancelled) setSource(null) })
    return () => { cancelled = true }
  }, [sourceId])

  const party = type.flow === "purchase" ? "fournisseur" : "client"
  const Party = type.flow === "purchase" ? "Fournisseur" : "Client"
  const issuer = result.document?.issuer.name?.trim()
  const suggestions = suggestionsOf(result.contact).flatMap((s) => parties.filter((p) => p.id === s.id))
  const addressee = result.addressed_to
    ? organizationName(organizations.find((o) => o.id === result.addressed_to?.organization_id))
      || result.document?.recipient.name
    : null
  // amounts are kept as printed: nothing is converted
  const printedCurrency = result.document?.currency
  const otherCurrency = printedCurrency && printedCurrency !== currency ? printedCurrency : null
  // a supplier's invoice or credit note has its own warning, with the total typed on screen
  const printedTotal = type.calculated && !isSupplierPaper(type) ? result.document?.total ?? null : null
  const gap = printedTotal !== null && total !== null ? printedTotal - total : 0
  const proposed = source && source.id === sourceId && linkTypeFor(type, source) ? source : null
  const linked = proposed !== null && links.some((l) => l.id === proposed.id && l.relation === "source")

  return (
    <>
      {result.type?.by === "opened_from" && (
        <Banner>
          <span>
            Type choisi d&apos;après l&apos;onglet {result.type.value === "order" ? "Ventes" : "Achats"}, le document ne le précise pas.
            {" "}{WRONG_DRAFT}
          </span>
        </Banner>
      )}
      {(result.company?.by === "selected" || result.company?.by === "decision") && (
        <Banner><span>Société à vérifier : le document ne la nomme pas clairement. {WRONG_DRAFT}</span></Banner>
      )}
      {result.issued_by_us && (
        <Banner><span>Ce document semble émis par votre société : il est probablement déjà dans l&apos;application.</span></Banner>
      )}
      {result.addressed_to && (
        <Banner><span>Ce document semble adressé à une autre société{addressee ? ` : ${addressee}` : ""}.</span></Banner>
      )}
      {!contactId && issuer && !result.issued_by_us && (
        <Banner>
          <span>{Party} inconnu : {issuer}</span>
          <span className="flex flex-wrap gap-2">
            {suggestions.map((c) => (
              <Button key={c.id} type="button" size="sm" variant="outline" onClick={() => onContact(c.id)}>{c.display_name}</Button>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={onCreateContact}>Créer le {party}</Button>
          </span>
        </Banner>
      )}
      {contactId && contactId === result.contact.id && inMediumRange(result.contact.probability) && (
        <Banner><span>{Party} à vérifier ({percent(result.contact.probability)})</span></Banner>
      )}
      {otherCurrency && (
        <Banner><span>Ce document est en {otherCurrency} : les prix ont été repris sans conversion en {currency}.</span></Banner>
      )}
      {result.checks.some((c) => c.code === "lines_total") && (
        <Banner><span>La somme des lignes ne correspond pas au total HT imprimé.</span></Banner>
      )}
      {Math.abs(gap) > 0.0005 && (
        <Banner><span>Total imprimé : {money(printedTotal)}, total calculé : {money(total)}. Vérifiez les prix, les remises et la TVA.</span></Banner>
      )}
      {proposed && (
        <Banner>
          <span>{linked ? "Relié à" : "Semble suivre"} {documentNumber(proposed)}</span>
          <span className="flex gap-2">
            <Button type="button" size="sm" variant="outline" disabled={busy}
              onClick={() => (linked ? onUnlink(proposed) : onLink(proposed))}>
              {linked ? "Retirer le lien" : "Relier"}
            </Button>
            <Button asChild size="sm" variant="outline"><Link href={docHref(proposed)}>Voir</Link></Button>
          </span>
        </Banner>
      )}
    </>
  )
}
