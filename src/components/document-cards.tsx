"use client"

import { useState } from "react"
import Link from "next/link"
import { MapPin } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { docHref, docTypeOf, documentNumber, money, statusLabel } from "@/lib/documents/kinds"
import type { LinkedDocument } from "@/lib/supabase/documents"
import { summarizeTaxes } from "@/lib/documents/tax-summary"
import type { DocumentFinancials, PriceComponent, Tax } from "@/types/database"

export function StatusBadge({ doc }: { doc: { kind: string; subtype: string | null; flow: string; status: string } }) {
  const variant = doc.status === "draft" ? "outline" : doc.status === "cancelled" ? "destructive" : "default"
  return <Badge variant={variant}>{statusLabel(doc)}</Badge>
}

// Totals as calculated by the database (quotes, orders and invoices).
export function TotalsBox({ financials, components = [], taxes = [], edit }: {
  financials: DocumentFinancials | null
  components?: PriceComponent[]
  taxes?: Tax[]
  edit?: {                                   // drafts: amounts taken from the paper can be calculated again
    total: boolean                           // asked, applied on saving
    taxIds: string[]
    onTotal: () => void
    onTax: (taxId: string) => void
    onVatOnLines?: () => void
  }
}) {
  const f = financials
  const taxRows = summarizeTaxes(components, taxes)
  // the paper's line amounts are part of the net total, not charges
  const lineGaps = components.filter((c) => c.line_id && c.method === "printed")
    .reduce((s, c) => s + Number(c.computed_amount), 0)
  const charges = Math.round((Number(f?.total_charges ?? 0) - lineGaps) * 1000) / 1000
  const gap = components.find((c) => !c.line_id && c.type === "charge" && c.method === "printed")
  const printedTaxes = new Set(components.filter((c) => !c.line_id && c.type === "tax" && c.method === "printed")
    .map((c) => c.tax_id))
  const recalculate = (asked: boolean, onClick: () => void) => (asked
    ? <span className="text-xs text-muted-foreground">calculé à l&apos;enregistrement</span>
    : <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={onClick}>Calculer</Button>)
  const row = (label: string, value: number | null | undefined, strong = false) => (
    <div className={`flex justify-between ${strong ? "border-t pt-2 font-semibold" : ""}`}>
      <span className={strong ? undefined : "text-muted-foreground"}>{label}</span>
      <span>{value === null || value === undefined ? "-" : money(value)}</span>
    </div>
  )
  return (
    <Card className="ml-auto w-full max-w-sm">
      <CardContent className="space-y-2 pt-6 text-sm">
        {row("Total HT", f?.total_net)}
        {row("Remises", f?.total_discounts)}
        {charges !== 0 && row("Frais", charges)}
        {taxRows.length === 0
          ? row("Taxes", f?.total_tax)
          : taxRows.map((t) => (
            <div key={t.key} className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">
                {t.label} <span className="text-xs">sur {money(t.base)}</span>
              </span>
              <span className="flex items-center gap-2">
                {edit && t.taxId && printedTaxes.has(t.taxId) && recalculate(edit.taxIds.includes(t.taxId), () => edit.onTax(t.taxId!))}
                {money(t.amount)}
              </span>
            </div>
          ))}
        {gap && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Écart avec le document</span>
            <span className="flex items-center gap-2">
              {edit && recalculate(edit.total, edit.onTotal)}
              {money(gap.computed_amount)}
            </span>
          </div>
        )}
        {row("Total TTC", f?.total, true)}
        {edit?.onVatOnLines && (
          <Button type="button" variant="outline" size="sm" onClick={edit.onVatOnLines}>Mettre la TVA sur les lignes</Button>
        )}
      </CardContent>
    </Card>
  )
}

// How a linked document relates to this one, by link type and direction.
// "source": this document comes from / acts on the other; "next": the other comes from this one.
const LINK_LABELS: Record<string, { source: string; next: string }> = {
  bills: { source: "Facture de", next: "Facturé par" },
  corrects: { source: "Corrige", next: "Corrigée par" },
  moves_stock_for: { source: "Mouvement de stock de", next: "Mouvement de stock :" },
}

function linkLabel(l: LinkedDocument): string {
  const known = LINK_LABELS[l.type]
  if (known) return known[l.relation]
  return l.relation === "source" ? "Issu de" : "Suite :"
}

export function LinkedDocuments({ links }: { links: LinkedDocument[] }) {
  if (links.length === 0) return null
  return (
    <Card>
      <CardHeader><CardTitle>Documents liés</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm">
        {links.map((l) => (
          <div key={`${l.id}-${l.relation}-${l.type}`} className="flex items-center gap-2">
            <span className="text-muted-foreground">{linkLabel(l)}</span>
            <Link className="underline hover:no-underline" href={docHref(l)}>
              {docTypeOf(l).singular} {documentNumber(l)}
            </Link>
            <StatusBadge doc={l} />
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export type TransportState = {
  delivery_address: string
  driver_contact_id: string   // "" = no driver
  vehicle: string
}

export const emptyTransport: TransportState = { delivery_address: "", driver_contact_id: "", vehicle: "" }

// "2026-12-12T09:30:00+00:00" -> the local "2026-12-12T10:30" a datetime-local input wants.
export function toLocalInput(value: string | null): string {
  if (!value) return ""
  const d = new Date(value)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// "dd/mm/yyyy hh:mm", local time.
export function formatDateTime(value: string): string {
  const d = new Date(value)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function transportPatch(t: TransportState) {
  const text = (s: string) => (s.trim() === "" ? null : s.trim())
  return {
    driver_contact_id: t.driver_contact_id || null,
    vehicle: text(t.vehicle),
    delivery_address: text(t.delivery_address),
  }
}

export type DriverOption = { id: string; display_name: string; role: "employee" | "carrier" }

const NO_VALUE = "__none"
const driverRoleLabel = { employee: "Employé", carrier: "Transporteur" } as const

// Transport of a delivery note. On a draft the fields are edited and the document's own
// save writes them. Once issued they are read-only, with "Modifier" to correct them, and
// the delivery status line (confirm / change the delivery).
export function TransportCard({ value, onChange, addresses, drivers, locked, canCorrect, onSave, saving, delivery }: {
  value: TransportState
  onChange: (v: TransportState) => void
  addresses: string[]          // the customer's delivery addresses, then its billing address
  drivers: DriverOption[]
  locked?: boolean             // the document is no longer a draft
  canCorrect?: boolean         // issued: transport and delivery can still be corrected
  onSave?: () => void          // saves the corrected transport of an issued note
  saving?: boolean
  delivery?: { deliveredAt: string | null; receivedBy: string | null; onConfirm: () => void }
}) {
  const [editing, setEditing] = useState(false)
  const [original, setOriginal] = useState<TransportState>(value)
  const set = (patch: Partial<TransportState>) => onChange({ ...value, ...patch })
  const readOnly = !!locked && !editing
  const driverName = drivers.find((d) => d.id === value.driver_contact_id)?.display_name

  return (
    <Card>
      <CardHeader><CardTitle>Transport</CardTitle></CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        {readOnly ? (
          <>
            <div className="space-y-1 md:col-span-2">
              <Label>Adresse de livraison</Label>
              <div className="text-sm">{value.delivery_address || "-"}</div>
            </div>
            <div className="space-y-1">
              <Label>Chauffeur</Label>
              <div className="text-sm">{driverName || "-"}</div>
            </div>
            <div className="space-y-1">
              <Label>Véhicule</Label>
              <div className="text-sm">{value.vehicle || "-"}</div>
            </div>
            {canCorrect && (
              <div className="md:col-span-2">
                <Button size="sm" variant="ghost" onClick={() => { setOriginal(value); setEditing(true) }}>Modifier</Button>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="space-y-2 md:col-span-2">
              <Label>Adresse de livraison</Label>
              <div className="flex gap-2">
                <Input value={value.delivery_address} onChange={(e) => set({ delivery_address: e.target.value })} />
                {addresses.length > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" size="icon" title="Adresses du client" aria-label="Adresses du client">
                        <MapPin className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {addresses.map((a) => (
                        <DropdownMenuItem key={a} onSelect={() => set({ delivery_address: a })}>{a}</DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Chauffeur</Label>
              <Select
                value={value.driver_contact_id || NO_VALUE}
                onValueChange={(v) => set({ driver_contact_id: v === NO_VALUE ? "" : v })}
              >
                <SelectTrigger className="w-full"><SelectValue placeholder="Choisir un chauffeur" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_VALUE}>Aucun</SelectItem>
                  {drivers.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.display_name} <span className="text-xs text-muted-foreground">{driverRoleLabel[d.role]}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Link className="text-xs underline hover:no-underline" href="/dashboard/contacts/add" target="_blank">
                Nouveau chauffeur
              </Link>
            </div>
            <div className="space-y-2">
              <Label>Véhicule (facultatif)</Label>
              <Input value={value.vehicle} onChange={(e) => set({ vehicle: e.target.value })} />
            </div>
            {locked && (
              <div className="flex gap-2 md:col-span-2">
                <Button variant="outline" onClick={onSave} disabled={saving}>
                  {saving ? "Enregistrement..." : "Enregistrer le transport"}
                </Button>
                <Button variant="ghost" disabled={saving} onClick={() => { onChange(original); setEditing(false) }}>Annuler</Button>
              </div>
            )}
          </>
        )}
        {locked && delivery && (
          <div className="flex flex-wrap items-center gap-2 border-t pt-4 text-sm md:col-span-2">
            {delivery.deliveredAt ? (
              <>
                <span>
                  Livré le {formatDateTime(delivery.deliveredAt)}
                  {delivery.receivedBy ? ` · reçu par ${delivery.receivedBy}` : ""}
                </span>
                {canCorrect && <Button size="sm" variant="ghost" onClick={delivery.onConfirm}>Modifier</Button>}
              </>
            ) : (
              <>
                <span className="text-muted-foreground">Livraison non confirmée</span>
                {canCorrect && <Button size="sm" onClick={delivery.onConfirm}>Confirmer la livraison</Button>}
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
