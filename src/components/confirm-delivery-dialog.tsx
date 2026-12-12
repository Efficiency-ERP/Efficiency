"use client"

// "Confirmer la livraison": when the goods reached the customer, and who received them.
// Used by the delivery note screen and by the sales overview.
import { useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { toLocalInput } from "@/components/document-cards"
import { errorMessage } from "@/lib/errors"
import { saveDelivery } from "@/lib/supabase/documents"

export function ConfirmDeliveryDialog({ documentId, number, deliveredAt, receivedBy, onClose, onSaved }: {
  documentId: string
  number: string
  deliveredAt: string | null        // current value when correcting; empty when confirming
  receivedBy: string | null
  onClose: () => void
  onSaved: () => void | Promise<void>
}) {
  const [when, setWhen] = useState(() => toLocalInput(deliveredAt ?? new Date().toISOString()))
  const [by, setBy] = useState(receivedBy ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    if (!when) { setError("Choisissez la date de livraison"); return }
    setBusy(true)
    setError(null)
    try {
      await saveDelivery(documentId, {
        delivered_at: new Date(when).toISOString(),
        received_by: by.trim() === "" ? null : by.trim(),
      })
      await onSaved()
    } catch (err) {
      setError(errorMessage(err, "L'opération a échoué"))
      setBusy(false)
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="bg-background fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-lg border p-6 shadow-lg">
          <Dialog.Title className="text-lg font-semibold">Confirmer la livraison {number}</Dialog.Title>
          <Dialog.Description className="sr-only">Date de livraison et personne qui a reçu la marchandise</Dialog.Description>
          {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          <div className="space-y-2">
            <Label>Livré le</Label>
            <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Reçu par (facultatif)</Label>
            <Input value={by} onChange={(e) => setBy(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>Annuler</Button>
            <Button onClick={save} disabled={busy}>{busy ? "Enregistrement..." : "Confirmer"}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
