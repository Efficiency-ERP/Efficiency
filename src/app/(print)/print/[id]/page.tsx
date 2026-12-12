"use client"

// Printable sheet of a sales document: the shared body plus print/close buttons.
import { use, useEffect, useState } from "react"
import { DocumentPrint, loadSheet, type Sheet } from "@/components/document-print"
import { errorMessage } from "@/lib/errors"

export default function PrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadSheet(id)
      .then((s) => (s ? setSheet(s) : setMissing(true)))
      .catch((err) => setError(errorMessage(err, "Le chargement a échoué")))
  }, [id])

  if (error) return <div className="p-8 text-red-700">{error}</div>
  if (missing) return <div className="p-8">Document introuvable</div>
  if (!sheet) return <div className="p-8 text-muted-foreground">Chargement...</div>

  return (
    <div className="relative min-h-screen bg-neutral-100 p-4 text-black print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-[210mm] justify-end gap-2 print:hidden">
        <button className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white" onClick={() => window.print()}>
          Imprimer
        </button>
        <button className="rounded-md border px-4 py-2 text-sm" onClick={() => window.close()}>Fermer</button>
      </div>
      <DocumentPrint sheet={sheet} />
    </div>
  )
}
