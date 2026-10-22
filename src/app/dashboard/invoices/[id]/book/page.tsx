"use client"

import { use, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { useContactsStore } from "@/contexts/contacts-store"
import { useArticlesStore } from "@/contexts/articles-store"
import { useMyOrganization } from "@/hooks/use-my-organization"
import { useActionLog } from "@/hooks/use-action-log"
import { createInvoice, getConsignments, getCounterpartInvoice, getInvoice, getInvoiceLines, getMirrorOf } from "@/lib/supabase/invoices"
import { createArticle, getArticleLinks, saveArticleLinks } from "@/lib/supabase/articles"
import { CONFIDENT_MATCH, suggestArticleMatches, type ArticleMatch } from "@/lib/articles/match"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select"
import { formatTaxCharges } from "@/components/tax-charges-editor"
import { castJson, formatTND } from "@/lib/utils"
import type { Article, ArticleLink, ConsignmentLine, DocumentAttributes, DocumentCharge, Invoice, InvoiceLine, InvoiceTotals, InvoiceType, Json, TaxCharge } from "@/types/database"

// One line's answer to "which of our articles is this?". null until someone
// has chosen — a line is never tied to an article nobody looked at.
type ArticleChoice = { kind: "article"; articleId: string } | { kind: "create" } | { kind: "none" } | null

const NONE = "__none__"
const CREATE = "__create__"

const REASON_LABEL: Record<ArticleMatch["reason"], string> = {
  linked: "déjà associé",
  code: "même code",
  similar: "proche",
}

// Books a sister organization's interco invoice on this side: the receiving
// organization gets its own copy, same number and totals, the other way
// round (a sale becomes a purchase and vice versa). Each organization has
// its own catalogue, so the lines are first tied to the receiver's own
// articles — the step that decides whose stock moves.
export default function BookIntercoInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { contacts, organizations, loading: contactsLoading } = useContactsStore()
  const { articles, addArticle, updateArticle: updateArticleInStore, loading: articlesLoading } = useArticlesStore()
  const { organizationByContactId } = useMyOrganization()
  const logAction = useActionLog("invoices")

  const [source, setSource] = useState<Invoice | null>(null)
  const [lines, setLines] = useState<InvoiceLine[]>([])
  const [consignments, setConsignments] = useState<ConsignmentLine[]>([])
  const [links, setLinks] = useState<ArticleLink[]>([])
  const [correctedCounterpart, setCorrectedCounterpart] = useState<Invoice | null>(null)
  const [choices, setChoices] = useState<Record<string, ArticleChoice>>({})
  const [step, setStep] = useState<"articles" | "review">("articles")
  const [notes, setNotes] = useState("")
  const [blocked, setBlocked] = useState<{ message: string; link?: { label: string; href: string } } | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const receiverId = source ? organizationByContactId.get(source.counterparty_id) : undefined
  const receiver = organizations.find((o) => o.id === receiverId)
  const issuer = organizations.find((o) => o.id === source?.organization_id)
  const issuerEntry = contacts.find((c) => c.internal_organization_id === source?.organization_id)
  const receiverArticles = useMemo(
    () => articles.filter((a) => a.organization_id === receiverId && a.active),
    [articles, receiverId]
  )
  const linkedArticleId = (sourceArticleId: string | null) =>
    links.find((l) => l.source_article_id === sourceArticleId)?.target_article_id ?? null

  // What the line was invoiced as, with the issuer's article type when we
  // still have it: a delivery fee should not be matched to a product.
  const sourceArticleFor = (line: InvoiceLine): Pick<Article, "code" | "designation" | "unit" | "type"> => {
    const article = articles.find((a) => a.id === line.article_id)
    return { code: line.code, designation: line.designation, unit: line.unit, type: article?.type ?? "product" }
  }

  useEffect(() => {
    if (contactsLoading || articlesLoading) return
    async function load() {
      try {
        const inv = await getInvoice(id)
        if (!inv) { setBlocked({ message: "Facture introuvable." }); return }
        setSource(inv)

        const receivingOrganization = organizationByContactId.get(inv.counterparty_id)
        if (!receivingOrganization || receivingOrganization === inv.organization_id) {
          setBlocked({ message: `${inv.number} n'est pas une facture interco.` })
          return
        }
        if (inv.mirror_of_document_id) {
          setBlocked({ message: `${inv.number} est déjà la copie d'une facture de l'autre organisation.`, link: { label: "Voir l'original", href: `/dashboard/invoices/${inv.mirror_of_document_id}` } })
          return
        }
        const existing = await getMirrorOf(inv.id)
        if (existing) {
          setBlocked({ message: `${inv.number} est déjà comptabilisée de l'autre côté.`, link: { label: "Voir la copie", href: `/dashboard/invoices/${existing.id}` } })
          return
        }

        // A correction books against the other side of the invoice it corrects,
        // so that invoice has to be booked here first.
        if (inv.subtype !== "standard" && inv.source_document_id) {
          const original = await getInvoice(inv.source_document_id)
          const counterpart = original ? await getCounterpartInvoice(original) : null
          if (!original || !counterpart) {
            setBlocked({
              message: `Comptabilisez d'abord la facture d'origine${original ? ` ${original.number}` : ""} de ce côté.`,
              link: original ? { label: `Comptabiliser ${original.number}`, href: `/dashboard/invoices/${original.id}/book` } : undefined,
            })
            return
          }
          setCorrectedCounterpart(counterpart)
        }

        const [invLines, invConsignments, receiverLinks] = await Promise.all([
          getInvoiceLines(inv.id),
          getConsignments(inv.id),
          getArticleLinks(receivingOrganization),
        ])
        setLines(invLines)
        setConsignments(invConsignments)
        setLinks(receiverLinks)
        setNotes(inv.notes || "")

        // Preselect only what is remembered or clearly the same article; every
        // other line waits for someone to choose.
        const candidates = articles.filter((a) => a.organization_id === receivingOrganization && a.active)
        const initial: Record<string, ArticleChoice> = {}
        for (const line of invLines) {
          if (!line.article_id) continue
          const linked = receiverLinks.find((l) => l.source_article_id === line.article_id)?.target_article_id
          const best = suggestArticleMatches(sourceArticleFor(line), candidates, linked)[0]
          initial[line.id] = best && best.score >= CONFIDENT_MATCH ? { kind: "article", articleId: best.article.id } : null
        }
        setChoices(initial)
        if (invLines.every((l) => !l.article_id)) setStep("review")
      } catch (err) {
        console.error(err)
        setBlocked({ message: "Échec du chargement de la facture." })
      } finally {
        setLoading(false)
      }
    }
    load()
    // Runs once the stores have loaded; the maps derived from them are stable after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, contactsLoading, articlesLoading])

  const articleLines = lines.filter((l) => l.article_id)
  const allChosen = articleLines.every((l) => choices[l.id])

  const choiceValue = (choice: ArticleChoice) =>
    !choice ? "" : choice.kind === "article" ? choice.articleId : choice.kind === "create" ? CREATE : NONE

  const setChoice = (lineId: string, value: string) => {
    const choice: ArticleChoice = value === CREATE ? { kind: "create" } : value === NONE ? { kind: "none" } : { kind: "article", articleId: value }
    setChoices((current) => ({ ...current, [lineId]: choice }))
  }

  const describeChoice = (line: InvoiceLine) => {
    const choice = choices[line.id]
    if (!line.article_id || !choice || choice.kind === "none") return <span className="text-amber-600">Sans article — pas de mouvement de stock</span>
    if (choice.kind === "create") return <span>Nouvel article {line.code} (créé à la confirmation)</span>
    const article = receiverArticles.find((a) => a.id === choice.articleId)
    return <span>{article ? `${article.code} — ${article.designation}` : "—"}</span>
  }

  // The issuer's article copied into the receiver's catalogue, empty stock:
  // the copy's own stock movement is what fills it.
  const copyArticleToReceiver = async (line: InvoiceLine): Promise<Article> => {
    const original = articles.find((a) => a.id === line.article_id)
    const created = await createArticle({
      type: original?.type ?? "product",
      code: original?.code ?? line.code,
      designation: original?.designation ?? line.designation,
      organization_id: receiverId!,
      unit: original?.unit ?? line.unit,
      unit_price_puht: original?.unit_price_puht ?? line.unit_price_excl_tax,
      transfer_price: original?.transfer_price ?? 0,
      tax_charges: original?.tax_charges ?? line.tax_charges,
      stock: { onHand: 0, minStock: 0 },
      consignment: original?.consignment ?? ({ enabled: false, packaging: [] } as unknown as Json),
      active: true,
    })
    addArticle(created)
    return created
  }

  const handleConfirm = async () => {
    if (!source || !receiverId || !issuerEntry) return
    setSaving(true)
    try {
      // Articles are created only now, so backing out of the page leaves the
      // receiver's catalogue untouched.
      const targetByLine = new Map<string, string>()
      for (const line of articleLines) {
        const choice = choices[line.id]
        if (choice?.kind === "article") targetByLine.set(line.id, choice.articleId)
        if (choice?.kind === "create") targetByLine.set(line.id, (await copyArticleToReceiver(line)).id)
      }

      const attributes = castJson<DocumentAttributes>(source.attributes)
      const { invoice, updatedArticles } = await createInvoice(
        {
          number: source.number,
          date: source.date,
          due_date: source.due_date,
          organization_id: receiverId,
          counterparty_kind: "contact",
          counterparty_id: issuerEntry.id,
          type: (source.subtype as InvoiceType) || "standard",
          flow: source.flow === "sale" ? "purchase" : "sale",
          direction: source.direction === "in" ? "out" : "in",
          payment_method: attributes.payment_method ?? null,
          original_invoice_id: correctedCounterpart?.id ?? null,
          notes: notes || null,
          charges: castJson<DocumentCharge[]>(source.charges),
          totals: castJson<InvoiceTotals>(source.totals),
          mirror_of_invoice_id: source.id,
        },
        lines.map((l) => ({
          article_id: targetByLine.get(l.id) ?? null,
          code: l.code,
          designation: l.designation,
          unit: l.unit,
          quantity: l.quantity,
          unit_price_excl_tax: l.unit_price_excl_tax,
          discount_percent: l.discount_percent,
          tax_charges: l.tax_charges,
          // What was actually charged on the original line, so both sides owe
          // the same deposits.
          consignments: consignments
            .filter((c) => c.source_line_id === l.id)
            .map((c) => ({ packaging_type: c.packaging_type, units_per_article: c.units_per_article, quantity: c.quantity, deposit_value: c.deposit_value, total: c.total })),
        }))
      )
      for (const article of updatedArticles) updateArticleInStore(article.id, article)

      // Remember each verified pair so the next invoice comes up pre-matched.
      const remembered = new Map<string, string>()
      for (const line of articleLines) {
        const target = targetByLine.get(line.id)
        if (line.article_id && target) remembered.set(line.article_id, target)
      }
      await saveArticleLinks([...remembered].map(([sourceArticleId, targetArticleId]) => ({
        source_article_id: sourceArticleId,
        target_organization_id: receiverId,
        target_article_id: targetArticleId,
      })))

      await logAction(`Booked interco invoice ${invoice.number} from ${issuer?.name ?? "sister organization"}`, invoice.id, receiverId)
      router.push(`/dashboard/invoices/${invoice.id}`)
    } catch (err) {
      console.error(err)
      alert(`Échec de la comptabilisation : ${err instanceof Error ? err.message : (err as { message?: string })?.message ?? "erreur inconnue"}`)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="text-muted-foreground">Chargement de la facture...</div>

  if (blocked || !source) return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <p className="text-muted-foreground">{blocked?.message ?? "Facture introuvable."}</p>
      <div className="flex gap-2">
        {blocked?.link && <Button onClick={() => router.push(blocked.link!.href)}>{blocked.link.label}</Button>}
        <Button variant="outline" onClick={() => router.back()}>Retour</Button>
      </div>
    </div>
  )

  const totals = castJson<InvoiceTotals>(source.totals)
  const isSale = source.direction === "in"
  const kindLabel = source.subtype === "credit" ? "l'avoir" : source.subtype === "debit" ? "la facture de débit" : "la facture"

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Comptabiliser {kindLabel} {source.number} chez {receiver?.name}</h1>
        <p className="text-muted-foreground">
          {isSale
            ? `Vente de ${issuer?.name} à ${receiver?.name} — devient un achat de ${receiver?.name}.`
            : `Achat de ${issuer?.name} auprès de ${receiver?.name} — devient une vente de ${receiver?.name}.`}
        </p>
      </div>

      <div className="flex gap-2 text-sm">
        <Badge variant={step === "articles" ? "default" : "outline"}>1. Vérifier les articles</Badge>
        <Badge variant={step === "review" ? "default" : "outline"}>2. Confirmer</Badge>
      </div>

      {step === "articles" ? (
        <Card>
          <CardHeader>
            <CardTitle>Vérifier les articles</CardTitle>
            <p className="text-sm text-muted-foreground">
              Chaque organisation a son propre catalogue. Associez chaque ligne à un article de {receiver?.name} :
              c&apos;est son stock qui bougera. Les correspondances les plus proches sont proposées.
            </p>
          </CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="text-left p-2">Facturé par {issuer?.name}</th>
                  <th className="text-right p-2">Qté</th>
                  <th className="text-left p-2">Article chez {receiver?.name}</th>
                </tr>
              </thead>
              <tbody>
                {articleLines.map((line) => {
                  const matches = suggestArticleMatches(sourceArticleFor(line), receiverArticles, linkedArticleId(line.article_id))
                  const suggestions = matches.slice(0, 3).filter((m) => m.reason !== "similar" || m.score > 0.2)
                  const others = matches.filter((m) => !suggestions.includes(m))
                  const choice = choices[line.id]
                  return (
                    <tr key={line.id} className={`border-b ${!choice ? "bg-amber-50 dark:bg-amber-950/20" : ""}`}>
                      <td className="p-2">
                        <div className="font-medium">{line.code}</div>
                        <div className="text-muted-foreground">{line.designation}</div>
                      </td>
                      <td className="p-2 text-right whitespace-nowrap">{line.quantity} {line.unit || ""}</td>
                      <td className="p-2 w-[55%]">
                        <Select value={choiceValue(choice)} onValueChange={(v) => setChoice(line.id, v)}>
                          <SelectTrigger><SelectValue placeholder="À choisir — aucune correspondance sûre" /></SelectTrigger>
                          <SelectContent>
                            {suggestions.length > 0 && (
                              <SelectGroup>
                                <SelectLabel>Suggestions</SelectLabel>
                                {suggestions.map((m) => (
                                  <SelectItem key={m.article.id} value={m.article.id}>
                                    {m.article.code} — {m.article.designation}
                                    <span className="ml-2 text-xs text-muted-foreground">{REASON_LABEL[m.reason]}{m.reason === "similar" ? ` ${Math.round(m.score * 100)} %` : ""}</span>
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            )}
                            {others.length > 0 && (
                              <>
                                <SelectSeparator />
                                <SelectGroup>
                                  <SelectLabel>Autres articles de {receiver?.name}</SelectLabel>
                                  {others.map((m) => (
                                    <SelectItem key={m.article.id} value={m.article.id}>{m.article.code} — {m.article.designation}</SelectItem>
                                  ))}
                                </SelectGroup>
                              </>
                            )}
                            <SelectSeparator />
                            <SelectItem value={CREATE}>+ Créer chez {receiver?.name} (copie de {line.code})</SelectItem>
                            <SelectItem value={NONE}>Sans article — pas de mouvement de stock</SelectItem>
                          </SelectContent>
                        </Select>
                        {!choice && <div className="mt-1 text-xs text-amber-600">Aucune correspondance sûre : choisissez un article.</div>}
                        {choice?.kind === "none" && <div className="mt-1 text-xs text-amber-600">Le stock de {receiver?.name} ne bougera pas pour cette ligne.</div>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {lines.length > articleLines.length && (
              <p className="mt-3 text-sm text-muted-foreground">
                {lines.length - articleLines.length} ligne(s) libre(s) sans article chez {issuer?.name} : reprises telles quelles, sans mouvement de stock.
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader><CardTitle>En-tête</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-4 text-sm">
              <div><span className="text-muted-foreground">Organisation :</span> {receiver?.name}</div>
              <div><span className="text-muted-foreground">{isSale ? "Fournisseur" : "Client"} :</span> {issuer?.name}</div>
              <div><span className="text-muted-foreground">Numéro :</span> {source.number}</div>
              <div><span className="text-muted-foreground">Type :</span> <Badge variant="outline">{source.subtype}</Badge> {isSale ? "Achat" : "Vente"}</div>
              <div><span className="text-muted-foreground">Date :</span> {source.date}</div>
              <div><span className="text-muted-foreground">Échéance :</span> {source.due_date || "N/A"}</div>
              {correctedCounterpart && (
                <div><span className="text-muted-foreground">Corrige la facture :</span> {correctedCounterpart.number}</div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Lignes</CardTitle></CardHeader>
            <CardContent>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b"><th className="text-left p-2">Désignation</th><th className="text-right p-2">Qté</th><th className="text-right p-2">PUHT</th><th className="text-left p-2">Taxes</th><th className="text-left p-2">Article chez {receiver?.name}</th></tr>
                </thead>
                <tbody>
                  {lines.map((line) => (
                    <tr key={line.id} className="border-b">
                      <td className="p-2">{line.code} — {line.designation}</td>
                      <td className="p-2 text-right">{line.quantity} {line.unit || ""}</td>
                      <td className="p-2 text-right">{line.unit_price_excl_tax}</td>
                      <td className="p-2">{formatTaxCharges(castJson<TaxCharge[]>(line.tax_charges))}</td>
                      <td className="p-2">{describeChoice(line)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {consignments.length > 0 && (
                <p className="mt-3 text-sm text-muted-foreground">
                  Consignations reprises à l&apos;identique : {consignments.map((c) => `${c.quantity} × ${c.packaging_type}`).join(", ")}.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Totaux (identiques à l&apos;original)</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between"><span>Total HT :</span><span>{formatTND(totals.subtotal_excl_tax || 0)}</span></div>
              {Object.entries(totals.chargesByKey || {}).map(([key, amount]) => (
                <div key={key} className="flex justify-between"><span>{key} :</span><span>{formatTND(amount)}</span></div>
              ))}
              <div className="flex justify-between font-bold border-t pt-2"><span>TTC :</span><span>{formatTND(totals.total_incl_tax || 0)}</span></div>
            </CardContent>
          </Card>

          <div className="grid gap-2">
            <Label>Notes</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (facultatif)..." />
          </div>
        </>
      )}

      <div className="flex gap-4">
        {step === "articles" ? (
          <Button onClick={() => setStep("review")} disabled={!allChosen}>Continuer</Button>
        ) : (
          <>
            <Button onClick={handleConfirm} disabled={saving || !issuerEntry}>{saving ? "Enregistrement..." : "Confirmer"}</Button>
            {articleLines.length > 0 && <Button variant="outline" onClick={() => setStep("articles")}>Retour aux articles</Button>}
          </>
        )}
        <Button variant="ghost" onClick={() => router.back()}>Annuler</Button>
      </div>
    </div>
  )
}
