"use client"

// Step 1: what the paper is, and for which of the user's companies.
import { Heading, Note } from "@/components/review-ui"
import { partyWord, TYPE_NAMES } from "@/components/review-store"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { READABLE_TYPES, suggestedFirst } from "@/lib/ai/reading-choice"
import { percent } from "@/lib/ai/reading-lines"
import { HIGH, MEDIUM, type ReadableType, type ReadingResult } from "@/lib/ai/reading"
import { organizationName } from "@/lib/labels"
import type { OrganizationWithContact } from "@/types/database"

// Why the type or the company deserves a look, one sentence each.
function doubts(result: ReadingResult, type: ReadableType | null, companyKnown: boolean): string[] {
  const list: string[] = []
  const { type: read, company } = result
  if (read?.value === "expense") list.push("Le document ressemble à un ticket ou à un petit frais.")
  else if (!type) list.push("Le type du document n'est pas certain.")
  else if (read?.by === "opened_from") {
    list.push("Le document ne dit pas s'il s'agit d'un achat ou d'une vente : le type vient de l'onglet où le fichier a été ajouté.")
  } else if (read?.by === "decision" && read.probability >= MEDIUM && read.probability < HIGH) {
    list.push(`Le type a été déduit du document (${percent(read.probability)}).`)
  }
  if (!companyKnown) list.push("Votre société n'a pas été reconnue sur le document.")
  else if (company.by === "selected") list.push("Le document ne dit pas pour quelle société il est : c'est celle où le fichier a été ajouté.")
  else if (company.by === "decision") list.push(`La société a été déduite du document (${percent(company.probability)}).`)
  if (result.issued_by_us) list.push("Le document semble émis par votre société.")
  if (result.addressed_to) list.push("Le document semble adressé à une autre société.")
  return list
}

export function StepDocument({ result, type, companyId, companies, busy, onPick }: {
  result: ReadingResult
  type: ReadableType | null
  companyId: string | null
  companies: OrganizationWithContact[]      // those the user can write in
  busy: boolean
  onPick: (next: { companyId?: string; type?: ReadableType }) => void
}) {
  return (
    <div className="space-y-4">
      <Heading>Quel est ce document ?</Heading>
      {doubts(result, type, !!companyId).map((d) => <Note key={d}>{d}</Note>)}
      <div className="space-y-1">
        <Label htmlFor="review-type">Type de document</Label>
        <Select value={type ?? ""} disabled={busy} onValueChange={(v) => onPick({ type: v as ReadableType })}>
          <SelectTrigger id="review-type" className="w-full"><SelectValue placeholder="Choisir le type" /></SelectTrigger>
          <SelectContent>
            {READABLE_TYPES.map((t) => (
              <SelectItem key={t} value={t}>{TYPE_NAMES[t]} ({partyWord(t).toLowerCase()})</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="review-company">Votre société</Label>
        <Select value={companyId ?? ""} disabled={busy} onValueChange={(v) => onPick({ companyId: v })}>
          <SelectTrigger id="review-company" className="w-full"><SelectValue placeholder="Choisir la société" /></SelectTrigger>
          <SelectContent>
            {suggestedFirst(companies, result).map((o) => (
              <SelectItem key={o.id} value={o.id}>{organizationName(o)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {busy && <p className="text-sm text-muted-foreground">Recherche des correspondances...</p>}
    </div>
  )
}
