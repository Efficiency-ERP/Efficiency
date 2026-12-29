"use client"

// What one line can become, and its quantity, packaging and price.
import { useState } from "react"
import { CreateArticleDialog } from "@/components/reading-create-dialogs"
import { Choice, type StepProps } from "@/components/review-ui"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { closestByName, pickedId, plainText, suggestionsOf } from "@/lib/ai/reading-lines"
import type { ReadLine } from "@/lib/ai/reading"
import type { ReviewLine } from "@/lib/ai/review"
import type { OrganizationArticle } from "@/types/database"

const BASE_UNIT = "base"

export function LineChoices({ result, type, ctx, state, line, read, onPatch, onReload }: StepProps & {
  line: ReviewLine
  read: ReadLine
  onPatch: (patch: Partial<ReviewLine>) => void
  onReload: () => Promise<void>
}) {
  const [searching, setSearching] = useState(false)
  const [search, setSearch] = useState("")
  const [creating, setCreating] = useState(false)
  const decision = result.lines[line.index]
  // a receipt only moves stock: stocked articles, and no free text
  const onStock = type === "receipt"
  const articles = ctx.articles.filter((a) => a.id !== null && (!onStock || ctx.stockedIds.has(a.id)))

  const proposedIds = decision
    ? [pickedId(decision.article), ...suggestionsOf(decision.article).map((s) => s.id)] : []
  const proposed = [...new Set([line.articleId, ...proposedIds])]
    .flatMap((id) => articles.filter((a) => a.id === id))

  const wanted = plainText(search)
  const found = wanted
    ? articles.filter((a) => plainText(`${a.code ?? ""} ${a.name ?? ""}`).includes(wanted)).slice(0, 6)
    : closestByName(read.label, articles, 6)

  const choose = (articleId: string) => {
    setSearching(false)
    setSearch("")
    if (articleId === line.articleId) { onPatch({ keep: true, asText: false, confirmed: true }); return }
    const packagingId = decision && decision.article.id === articleId ? pickedId(decision.packaging) : null
    onPatch({ keep: true, asText: false, confirmed: true, articleId, packagingId })
  }

  const option = (a: OrganizationArticle) => (
    <Choice key={a.id} title={a.name} hint={a.code} tag={proposedIds.includes(a.id) ? "Proposé" : undefined}
      selected={line.keep && !line.asText && line.articleId === a.id} onClick={() => choose(a.id!)} />
  )
  const packagings = ctx.packagings.filter((p) => p.article_id === line.articleId)
  const vatRate = read.vat_rate ?? 19

  return (
    <div className="space-y-2">
      {proposed.map(option)}
      <Choice title="Créer l'article" hint={`Nom et TVA ${String(vatRate).replace(".", ",")} % déjà remplis`}
        tag={proposed.length === 0 ? "Proposé" : undefined} onClick={() => setCreating(true)} />
      <Choice title="Choisir un article existant" hint="Rechercher…" onClick={() => setSearching((s) => !s)} />
      {searching && (
        <div className="space-y-2 rounded-lg border p-3">
          <Input autoFocus aria-label="Rechercher un article" placeholder="Nom ou référence" value={search}
            onChange={(e) => setSearch(e.target.value)} />
          {found.map(option)}
          {found.length === 0 && <p className="text-sm text-muted-foreground">{wanted ? "Aucun article trouvé." : "Tapez un nom."}</p>}
        </div>
      )}
      {!onStock && (
        <Choice title="Garder en texte" hint="Achat ponctuel, sans stock" selected={line.keep && line.asText}
          onClick={() => onPatch({ keep: true, asText: true, articleId: null, packagingId: null, confirmed: true })} />
      )}
      <Choice title="Ne pas garder la ligne" hint="Elle ne sera pas sur le document" selected={!line.keep}
        onClick={() => onPatch({ keep: false, confirmed: true })} />

      {line.keep && (
        <div className="grid gap-3 pt-2 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="review-quantity">Quantité</Label>
            <Input id="review-quantity" inputMode="decimal" value={line.quantity}
              onChange={(e) => onPatch({ quantity: e.target.value })} />
          </div>
          {!line.asText && packagings.length > 0 && (
            <div className="space-y-1">
              <Label htmlFor="review-packaging">Conditionnement</Label>
              <Select value={line.packagingId ?? BASE_UNIT} onValueChange={(v) => onPatch({ packagingId: v === BASE_UNIT ? null : v })}>
                <SelectTrigger id="review-packaging" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={BASE_UNIT}>Unité de base</SelectItem>
                  {packagings.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name} ({Number(p.units_per_package)})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="review-price">Prix unitaire</Label>
            <Input id="review-price" inputMode="decimal" value={line.unitPrice}
              onChange={(e) => onPatch({ unitPrice: e.target.value })} />
          </div>
        </div>
      )}

      {creating && (
        <CreateArticleDialog label={read.label} read={read} pick={decision?.article ?? null} articles={articles}
          tenantId={ctx.organization.tenant_id} date={state.date}
          onClose={() => setCreating(false)}
          onChoose={(id) => { setCreating(false); choose(id) }}
          onCreated={async (article) => {
            setCreating(false)
            onPatch({ keep: true, asText: false, confirmed: true, articleId: article.id, packagingId: null })
            await onReload()
          }} />
      )}
    </div>
  )
}
