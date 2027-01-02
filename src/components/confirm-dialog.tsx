"use client"

// Asks before an action that cannot be undone. Used in place of the browser's confirm(),
// which freezes the page while it is open: if (!(await confirmAction("Supprimer ... ?"))) return
import { useRef, useSyncExternalStore } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { Button } from "@/components/ui/button"

type Pending = { text: string; resolve: (yes: boolean) => void }

let pending: Pending | null = null
const listeners = new Set<() => void>()
const show = (next: Pending | null) => { pending = next; listeners.forEach((l) => l()) }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

export function confirmAction(text: string): Promise<boolean> {
  pending?.resolve(false)
  return new Promise((resolve) => show({ text, resolve }))
}

const answer = (yes: boolean) => {
  const asked = pending
  show(null)
  asked?.resolve(yes)
}

// Mounted once, in the dashboard shell. The question is the first sentence; the rest explains.
export function ConfirmDialog() {
  const asked = useSyncExternalStore(subscribe, () => pending, () => null)
  const back = useRef<HTMLButtonElement>(null)
  const end = asked ? asked.text.indexOf("?") + 1 : 0
  const question = asked ? (end ? asked.text.slice(0, end) : asked.text) : ""
  const verb = ["Supprimer", "Annuler", "Valider", "Émettre", "Clôturer"].find((v) => question.startsWith(v)) ?? "Confirmer"
  return (
    <Dialog.Root open={asked !== null} onOpenChange={(open) => { if (!open) answer(false) }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          role="alertdialog"
          onOpenAutoFocus={(e) => { e.preventDefault(); back.current?.focus() }}
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-lg border bg-background p-6 shadow-lg"
        >
          <Dialog.Title className="text-base font-semibold">{question}</Dialog.Title>
          <Dialog.Description className="text-sm text-muted-foreground">{end ? asked?.text.slice(end).trim() : ""}</Dialog.Description>
          <div className="flex justify-end gap-2">
            <Button ref={back} type="button" variant="outline" onClick={() => answer(false)}>Retour</Button>
            <Button type="button" variant={verb === "Supprimer" || verb === "Annuler" ? "destructive" : "default"} onClick={() => answer(true)}>
              {verb}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
