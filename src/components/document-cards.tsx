"use client"

import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { docHref, docTypeOf, documentNumber, money, statusLabel } from "@/lib/documents/kinds"
import type { LinkedDocument } from "@/lib/supabase/documents"
import { summarizeTaxes } from "@/lib/documents/tax-summary"
import type { DocumentFinancials, PriceComponent, Tax } from "@/types/database"

export function StatusBadge({ doc }: { doc: { kind: string; subtype: string | null; status: string } }) {
  const variant = doc.status === "draft" ? "outline" : doc.status === "cancelled" ? "destructive" : "default"
  return <Badge variant={variant}>{statusLabel(doc)}</Badge>
}

// Totals as calculated by the database (quotes and orders).
export function TotalsBox({ financials, components = [], taxes = [] }: {
  financials: DocumentFinancials | null
  components?: PriceComponent[]
  taxes?: Tax[]
}) {
  const f = financials
  const taxRows = summarizeTaxes(components, taxes)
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
        {f && Number(f.total_charges ?? 0) !== 0 && row("Frais", f.total_charges)}
        {taxRows.length === 0
          ? row("Taxes", f?.total_tax)
          : taxRows.map((t) => (
            <div key={t.key} className="flex justify-between">
              <span className="text-muted-foreground">
                {t.label} <span className="text-xs">sur {money(t.base)}</span>
              </span>
              <span>{money(t.amount)}</span>
            </div>
          ))}
        {row("Total TTC", f?.total, true)}
      </CardContent>
    </Card>
  )
}

export function LinkedDocuments({ links }: { links: LinkedDocument[] }) {
  if (links.length === 0) return null
  return (
    <Card>
      <CardHeader><CardTitle>Documents liés</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm">
        {links.map((l) => (
          <div key={`${l.id}-${l.relation}`} className="flex items-center gap-2">
            <span className="text-muted-foreground">{l.relation === "source" ? "Issu de" : "Suite :"}</span>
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
  received_by: string
  delivered_at: string      // datetime-local value
}

export const emptyTransport: TransportState = { delivery_address: "", driver_contact_id: "", vehicle: "", received_by: "", delivered_at: "" }

// "2026-12-12T09:30:00+00:00" -> the local "2026-12-12T10:30" a datetime-local input wants.
export function toLocalInput(value: string | null): string {
  if (!value) return ""
  const d = new Date(value)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function transportPatch(t: TransportState) {
  const text = (s: string) => (s.trim() === "" ? null : s.trim())
  return {
    driver_contact_id: t.driver_contact_id || null,
    vehicle: text(t.vehicle),
    delivery_address: text(t.delivery_address),
    received_by: text(t.received_by),
    delivered_at: t.delivered_at ? new Date(t.delivered_at).toISOString() : null,
  }
}

// Transport details of a delivery note. Editable on a draft and after issue.
// On an issued note it has its own save button; on a draft the document's save writes it.
export type DriverOption = { id: string; display_name: string; role: "employee" | "carrier" }

const NO_VALUE = "__none"
const driverRoleLabel = { employee: "Employé", carrier: "Transporteur" } as const

export function TransportCard({ value, onChange, addresses, drivers, onSave, saving }: {
  value: TransportState
  onChange: (v: TransportState) => void
  addresses: string[]          // the customer's delivery addresses, then its billing address
  drivers: DriverOption[]
  onSave?: () => void
  saving?: boolean
}) {
  const set = (patch: Partial<TransportState>) => onChange({ ...value, ...patch })
  return (
    <Card>
      <CardHeader><CardTitle>Transport</CardTitle></CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2 md:col-span-2">
          <Label>Adresse de livraison</Label>
          <Input value={value.delivery_address} onChange={(e) => set({ delivery_address: e.target.value })} />
          {addresses.length > 0 && (
            <Select value="" onValueChange={(a) => set({ delivery_address: a })}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Adresses du client" /></SelectTrigger>
              <SelectContent>
                {addresses.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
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
          <Label>Véhicule</Label>
          <Input value={value.vehicle} onChange={(e) => set({ vehicle: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label>Reçu par</Label>
          <Input value={value.received_by} onChange={(e) => set({ received_by: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label>Livré le</Label>
          <Input type="datetime-local" value={value.delivered_at} onChange={(e) => set({ delivered_at: e.target.value })} />
        </div>
        {onSave && (
          <div className="md:col-span-2">
            <Button variant="outline" onClick={onSave} disabled={saving}>
              {saving ? "Enregistrement..." : "Enregistrer le transport"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
