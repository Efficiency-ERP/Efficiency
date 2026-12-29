"use client"

// The lines of a document: editable on a draft, read-only once issued.
// Prices are per base unit, or per printed unit on a line read from a paper. For quotes
// and orders, each line also shows what the database calculated (net, discounts, taxes).
import Link from "next/link"
import { Fragment } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { frLabel } from "@/lib/labels"
import { money } from "@/lib/documents/kinds"
import { baseQuantity, isPrinted, numText, type ComponentState, type LineState } from "@/lib/documents/draft"
import type { DocType } from "@/lib/documents/kinds"
import type { ArticlePackaging, OrganizationArticle, Tax } from "@/types/database"

const NONE = "__none__"

export type LineWarning = {
  text: string
  href?: string
  action?: string
  actions?: { label: string; onClick: () => void }[]
}

export type LineQuantities = { ordered: number; delivered: number; remaining: number }

type VatChoice = { taxId: string | null; deductible: boolean }

export type LineVatProps = {
  options: Tax[]                                // the VAT taxes that apply to purchases
  isVat: (taxId: string | null) => boolean
  of: (line: LineState) => VatChoice
  exempt: boolean                               // the company recovers no VAT
  onTotal?: boolean                             // the VAT is the document's, not the lines'
  onChange: (key: string, choice: VatChoice) => void
}

type Props = {
  type: DocType
  editable: boolean
  lines: LineState[]
  articles: OrganizationArticle[]
  packagings: ArticlePackaging[]
  taxes: Tax[]
  warnings: Record<string, LineWarning[]>
  progress?: Record<string, LineQuantities | null>      // issued orders: ordered / delivered or received / remaining
  closed?: boolean                                      // closed order: the rest is no longer due
  vat?: LineVatProps                                    // purchases: the VAT of each line is chosen
  onArticle: (key: string, articleId: string) => void
  onPackaging: (key: string, packagingId: string | null) => void
  onQuantity: (key: string, text: string) => void
  onQuantityBlur: (key: string) => void
  onPrice: (key: string, text: string) => void
  onDescription: (key: string, text: string) => void
  onRemove: (key: string) => void
  onComponent: (key: string, index: number, patch: Partial<ComponentState>) => void
  onAddDiscount: (key: string) => void
  onCalculate: (key: string) => void                    // drops the line amount taken from the paper
}

// VAT select and "not deductible" box of one purchase line.
function LineVat({ line, vat }: { line: LineState; vat: LineVatProps }) {
  if (vat.onTotal) return <span className="text-muted-foreground">TVA : Sur le total</span>
  const { taxId, deductible } = vat.of(line)
  const chosen = line.components.find((c) => c.taxId === taxId)
  // a saved tax that is no longer valid stays selectable
  const outdated = taxId !== null && !vat.options.some((t) => t.id === taxId) ? taxId : null
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Select value={taxId ?? NONE} onValueChange={(v) => vat.onChange(line.key, { taxId: v === NONE ? null : v, deductible })}>
        <SelectTrigger className="h-7 w-[150px]" aria-label="TVA"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>Aucune TVA</SelectItem>
          {vat.options.map((t) => <SelectItem key={t.id} value={t.id}>{taxLabel(t)}</SelectItem>)}
          {outdated && <SelectItem value={outdated}>{chosen?.code ?? "TVA"}</SelectItem>}
        </SelectContent>
      </Select>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={vat.exempt || !deductible}
          disabled={vat.exempt || taxId === null}
          onChange={(e) => vat.onChange(line.key, { taxId, deductible: !e.target.checked })}
        />
        TVA non déductible
      </label>
      {chosen && chosen.id && !line.vat && chosen.state !== "disabled" && (
        <span className="text-muted-foreground">= {money(chosen.computedAmount)}</span>
      )}
    </div>
  )
}

const taxLabel = (t: Tax) => `${frLabel(t.labels, t.code)}${t.method === "percent" ? ` ${Number(t.rate)} %` : ""}`

const articleLabel = (a: OrganizationArticle) => `${a.code ?? ""} — ${a.name ?? ""}`

function componentLabel(c: ComponentState, taxes: Tax[]): string {
  if (c.taxId) {
    const t = taxes.find((x) => x.id === c.taxId)
    return t ? frLabel(t.labels, t.code) : c.code
  }
  if (c.type === "discount") return c.code === "REMISE-CLIENT" ? "Remise client" : "Remise"
  return "Frais"
}

export function DocumentLinesTable(p: Props) {
  const { type, editable, lines } = p
  const columns = 2 + (type.priced ? 2 : 0) + (type.calculated ? 2 : 0) + (p.progress ? 3 : 0) + (editable ? 1 : 0)

  return (
    <div className="space-y-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Désignation</TableHead>
            <TableHead>Conditionnement</TableHead>
            <TableHead className="w-[110px]">Quantité</TableHead>
            {p.progress && <TableHead className="text-right">{type.flow === "purchase" ? "Reçu" : "Livré"}</TableHead>}
            {p.progress && <TableHead className="text-right">Reste</TableHead>}
            {type.priced && <TableHead className="w-[140px]">Prix unitaire HT</TableHead>}
            {type.calculated && <TableHead className="text-right">Net HT</TableHead>}
            {type.calculated && <TableHead className="text-right">Taxes</TableHead>}
            {editable && <TableHead className="w-[60px]" />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.length === 0 && (
            <TableRow><TableCell colSpan={columns} className="text-center text-muted-foreground">Aucune ligne</TableCell></TableRow>
          )}
          {lines.map((l) => {
            const article = p.articles.find((a) => a.id === l.articleId)
            const options = p.packagings.filter((x) => x.article_id === l.articleId)
            const packaging = options.find((x) => x.id === l.packagingId)
            const taxTotal = l.components
              .filter((c) => c.type === "tax" && c.state !== "disabled")
              .reduce((s, c) => s + c.computedAmount, 0)
            const q = p.progress?.[l.key]
            const warnings = p.warnings[l.key] ?? []
            return (
              <Fragment key={l.key}>
                <TableRow className={l.crateOf ? "bg-muted/30" : undefined}>
                  <TableCell className="min-w-[240px]">
                    {editable && !l.free ? (
                      <Select value={l.articleId ?? NONE} onValueChange={(v) => v !== NONE && p.onArticle(l.key, v)}>
                        <SelectTrigger><SelectValue placeholder="Choisir un article" /></SelectTrigger>
                        <SelectContent>
                          {p.articles.map((a) => <SelectItem key={a.id!} value={a.id!}>{articleLabel(a)}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    ) : editable ? (
                      <Input placeholder="Désignation" value={l.description} onChange={(e) => p.onDescription(l.key, e.target.value)} />
                    ) : (
                      <span>{l.description || (article ? articleLabel(article) : "")}</span>
                    )}
                    {l.crateOf && <div className="mt-1 text-xs text-muted-foreground">Consigne liée au conditionnement</div>}
                    {isPrinted(l) && (
                      <div className="mt-1 text-xs text-muted-foreground">
                        Sur le document : {[l.printedCode, l.printedLabel].filter(Boolean).join(" — ")}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="min-w-[160px]">
                    {editable && options.length > 0 ? (
                      <Select value={l.packagingId ?? NONE} onValueChange={(v) => p.onPackaging(l.key, v === NONE ? null : v)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Unité</SelectItem>
                          {options.map((o) => <SelectItem key={o.id} value={o.id}>{o.name} ({Number(o.units_per_package)})</SelectItem>)}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-sm">{packaging ? `${packaging.name} (${Number(packaging.units_per_package)})` : "-"}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {editable ? (
                      <Input
                        inputMode="decimal"
                        value={l.quantity}
                        onChange={(e) => p.onQuantity(l.key, e.target.value)}
                        onBlur={() => p.onQuantityBlur(l.key)}
                      />
                    ) : (
                      <span>{l.quantity}</span>
                    )}
                    {packaging && (
                      <div className="mt-1 text-xs text-muted-foreground">= {baseQuantity(l, p.packagings)} en unités de base</div>
                    )}
                  </TableCell>
                  {p.progress && <TableCell className="text-right">{q ? q.delivered : "-"}</TableCell>}
                  {p.progress && (
                    <TableCell className="text-right">
                      {!q ? "-" : p.closed && q.remaining > 0
                        ? <span className="text-muted-foreground line-through" title="Commande clôturée">{q.remaining}</span>
                        : q.remaining}
                    </TableCell>
                  )}
                  {type.priced && (
                    <TableCell>
                      {editable ? (
                        <Input inputMode="decimal" value={l.unitPrice} onChange={(e) => p.onPrice(l.key, e.target.value)} />
                      ) : (
                        <span>{l.unitPrice === "" ? "" : money(Number(l.unitPrice.replace(",", ".")))}</span>
                      )}
                      {l.priceBase > 1 && <div className="mt-1 text-xs text-muted-foreground">pour {numText(l.priceBase)} unités</div>}
                    </TableCell>
                  )}
                  {type.calculated && (
                    <TableCell className="text-right">
                      {l.netAmount === null ? "-" : money(l.netAmount)}
                      {l.docAmount !== null && (
                        <div className="mt-1 flex items-center justify-end gap-2 text-xs text-muted-foreground">
                          Montant du document
                          {editable && (
                            <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-xs"
                              onClick={() => p.onCalculate(l.key)}>Calculer</Button>
                          )}
                        </div>
                      )}
                    </TableCell>
                  )}
                  {type.calculated && <TableCell className="text-right">{l.id ? money(taxTotal) : "-"}</TableCell>}
                  {editable && (
                    <TableCell>
                      <Button variant="ghost" size="sm" onClick={() => p.onRemove(l.key)} aria-label="Supprimer la ligne">✕</Button>
                    </TableCell>
                  )}
                </TableRow>

                {type.calculated && (l.components.length > 0 || (editable && (l.id || (p.vat && (l.articleId || l.free || l.printedLabel))))) && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={columns} className="bg-muted/20 py-2">
                      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                        {editable && p.vat && <LineVat line={l} vat={p.vat} />}
                        {l.components.map((c, i) => (editable && p.vat?.isVat(c.taxId)) ? null : (
                          <div key={c.id ?? `${c.code}-${i}`} className="flex items-center gap-2">
                            {editable && (
                              <input
                                type="checkbox"
                                checked={c.state !== "disabled"}
                                onChange={(e) => p.onComponent(l.key, i, { state: e.target.checked ? "applied" : "disabled" })}
                                aria-label={`Appliquer ${componentLabel(c, p.taxes)}`}
                              />
                            )}
                            <span className={c.state === "disabled" ? "text-muted-foreground line-through" : undefined}>
                              {componentLabel(c, p.taxes)}
                              {p.vat && !editable && !c.deductible && c.state !== "disabled" ? " (non déductible)" : ""}
                            </span>
                            {c.type !== "tax" && c.method === "percent" && editable ? (
                              <span className="flex items-center gap-1">
                                <Input className="h-7 w-[70px]" inputMode="decimal" value={c.value}
                                  onChange={(e) => p.onComponent(l.key, i, { value: e.target.value })} />
                                %
                              </span>
                            ) : (
                              <span className="text-muted-foreground">
                                {c.method === "percent" ? `${c.value} %` : money(Number(c.value.replace(",", ".")))}
                              </span>
                            )}
                            {c.id && c.state !== "disabled" && <span className="text-muted-foreground">= {money(c.computedAmount)}</span>}
                          </div>
                        ))}
                        {editable && l.id && (
                          <Button variant="outline" size="sm" onClick={() => p.onAddDiscount(l.key)}>Ajouter une remise</Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )}

                {warnings.map((w) => (
                  <TableRow key={`${l.key}-${w.text}`} className="hover:bg-transparent">
                    <TableCell colSpan={columns} className="py-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-50 px-3 py-1.5 text-sm text-amber-800">
                        <span>{w.text}</span>
                        {w.actions && (
                          <span className="flex flex-wrap gap-2">
                            {w.actions.map((a) => (
                              <Button key={a.label} type="button" size="sm" variant="outline" onClick={a.onClick}>{a.label}</Button>
                            ))}
                          </span>
                        )}
                        {w.href && (
                          <Button asChild size="sm" variant="outline"><Link href={w.href}>{w.action ?? "Corriger"}</Link></Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </Fragment>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
