"use client"

// Step 2: the supplier or customer, then the number and date of the paper.
import { useState } from "react"
import { CreateContactDialog } from "@/components/reading-create-dialogs"
import { Choice, Heading, type StepProps } from "@/components/review-ui"
import { partyWord } from "@/components/review-store"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { plainText, suggestionsOf } from "@/lib/ai/reading-lines"
import type { ReviewParty } from "@/lib/ai/review"

export function StepParty({ result, type, ctx, state, onChange }: StepProps) {
  const [search, setSearch] = useState("")
  const [creating, setCreating] = useState(false)
  const read = result.document!.issuer
  const word = partyWord(type).toLowerCase()

  const chosen = ctx.parties.find((p) => p.id === state.contactId)
  const suggested = suggestionsOf(result.contact).flatMap((s) => ctx.parties.filter((p) => p.id === s.id && p.id !== chosen?.id))
  const wanted = plainText(search)
  const found = wanted
    ? ctx.parties.filter((p) => plainText(`${p.display_name} ${p.legal_name} ${p.tax_id ?? ""}`).includes(wanted)).slice(0, 6)
    : []

  const choose = (party: ReviewParty) => {
    setSearch("")
    onChange({ contactId: party.id, contactConfirmed: true })
  }
  const option = (p: ReviewParty, tag?: string) => (
    <Choice key={p.id} title={p.display_name} hint={p.tax_id ? `MF ${p.tax_id}` : undefined} tag={tag}
      selected={p.id === state.contactId} onClick={() => choose(p)} />
  )

  return (
    <div className="space-y-4">
      <Heading>{chosen ? `Est-ce bien ce ${word} ?` : `Qui est le ${word} ?`}</Heading>
      <div className="rounded-md bg-amber-50 p-3 text-sm">
        <div className="font-semibold">{read.name ?? "Nom non lu"}</div>
        <div className="text-muted-foreground">
          {[read.tax_id && `MF ${read.tax_id}`, read.address, read.phone].filter(Boolean).join(" · ") || "Lu sur le document"}
        </div>
      </div>
      <div className="space-y-2">
        {chosen && option(chosen)}
        {suggested.map((p) => option(p, "Proposé"))}
        <div className="space-y-2 rounded-lg border p-3">
          <Label htmlFor="review-party-search">Chercher un {word} existant</Label>
          <Input id="review-party-search" placeholder="Nom ou matricule fiscal" value={search} onChange={(e) => setSearch(e.target.value)} />
          {found.map((p) => option(p))}
          {wanted && found.length === 0 && <p className="text-sm text-muted-foreground">Aucun {word} trouvé.</p>}
        </div>
        <Choice title={`Créer le ${word}`} hint="Rempli avec ce qui est écrit sur le document" onClick={() => setCreating(true)} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="review-number">Numéro du document</Label>
          <Input id="review-number" value={state.number} onChange={(e) => onChange({ number: e.target.value })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="review-date">Date du document</Label>
          <Input id="review-date" type="date" value={state.date} onChange={(e) => onChange({ date: e.target.value })} />
        </div>
      </div>
      {creating && (
        <CreateContactDialog role={type === "order" ? "customer" : "supplier"} party={read} tenantId={ctx.organization.tenant_id}
          onClose={() => setCreating(false)}
          onCreated={(id) => { setCreating(false); onChange({ contactId: id, contactConfirmed: true }) }} />
      )}
    </div>
  )
}
