"use client"

// What to take into stock from a supplier invoice: per stocked line, what is invoiced,
// already received, and received now (in the line's own unit).
import { useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { numText } from "@/lib/documents/draft"
import type { ReceiveRow } from "@/lib/documents/purchase-checks"
import { parseNumber } from "@/lib/documents/kinds"

export function ReceiveDialog({ issue, rows, busy, onClose, onConfirm }: {
  issue: boolean                    // the invoice is validated at the same time
  rows: ReceiveRow[]
  busy: boolean
  onClose: () => void
  onConfirm: (received: Record<string, number>) => void
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.filter((r) => r.exact).map((r) => [r.lineId, numText(r.remaining)])))
  const [error, setError] = useState<string | null>(null)

  const confirm = () => {
    const received: Record<string, number> = {}
    for (const [lineId, text] of Object.entries(values)) {
      const n = parseNumber(text)
      if (n === null || n < 0) { setError("Chaque quantité à recevoir doit être un nombre positif ou zéro"); return }
      received[lineId] = n
    }
    onConfirm(received)
  }

  const title = issue ? "Valider et réceptionner" : "Réceptionner"

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="bg-background fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-lg border p-6 shadow-lg">
          <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
          <Dialog.Description className="text-sm text-muted-foreground">
            {issue ? "La facture ne pourra plus être modifiée. " : ""}Une réception datée d&apos;aujourd&apos;hui mettra le stock à jour.
          </Dialog.Description>
          {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Désignation</TableHead>
                <TableHead className="text-right">Facturé</TableHead>
                <TableHead className="text-right">Déjà reçu</TableHead>
                <TableHead className="w-[140px]">À recevoir</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.lineId}>
                  <TableCell>
                    {r.description}
                    {r.packaging && <div className="text-xs text-muted-foreground">{r.packaging}</div>}
                  </TableCell>
                  <TableCell className="text-right">{numText(r.invoiced)}</TableCell>
                  <TableCell className="text-right">{numText(r.received)}</TableCell>
                  <TableCell>
                    {r.exact ? (
                      <Input inputMode="decimal" aria-label={`Quantité à recevoir : ${r.description}`} value={values[r.lineId]}
                        onChange={(e) => setValues((prev) => ({ ...prev, [r.lineId]: e.target.value }))} />
                    ) : (
                      <span className="text-xs text-muted-foreground">Le reste, calculé automatiquement</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>Annuler</Button>
            <Button onClick={confirm} disabled={busy}>{busy ? "Enregistrement..." : title}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
