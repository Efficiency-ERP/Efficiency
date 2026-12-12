// Turns a database error into a sentence the user can act on.
export function errorMessage(err: unknown, fallback = "L'enregistrement a échoué"): string {
  const e = err as { code?: string; message?: string; details?: string } | null
  if (!e) return fallback
  if (e.code === "23505") {
    if (e.message?.includes("tax_id")) return "Ce matricule fiscal est déjà utilisé par un autre contact"
    if (e.message?.includes("code")) return "Ce code est déjà utilisé"
    if (e.message?.includes("barcode")) return "Ce code-barres est déjà utilisé"
    if (e.message?.includes("is_default")) return "Cette société a déjà un tarif par défaut"
    return "Cet élément existe déjà"
  }
  const known = documentErrorMessage(e.message)
  if (known) return known
  if (e.code === "42501") return "Vous n'avez pas le droit de faire cette modification"
  if (e.code === "23503") return "Cet élément est utilisé ailleurs et ne peut pas être supprimé"
  return e.message || fallback
}

// Messages raised by the document functions and triggers (slice 2).
function documentErrorMessage(message: string | undefined): string | null {
  if (!message) return null
  const m = message
  if (m.includes("choose a contact before issuing")) return "Choisissez un client avant d'émettre le document"
  if (m.includes("add at least one line before issuing")) return "Ajoutez au moins une ligne avant d'émettre le document"
  if (m.includes("only a draft can be issued")) return "Seul un brouillon peut être émis"
  if (m.includes("only a draft can be deleted")) return "Seul un brouillon peut être supprimé"
  if (m.includes("cannot be changed")) return "Un document émis ou annulé ne peut plus être modifié"
  if (m.includes("documents: already cancelled")) return "Ce document est déjà annulé"
  if (m.includes("a draft is deleted, not cancelled")) return "Un brouillon se supprime, il ne s'annule pas"
  if (m.includes("cancel the delivery notes of this order first")) return "Annulez d'abord les bons de livraison de cette commande"
  if (m.includes("only an issued document can be continued")) return "Seul un document émis peut être poursuivi"
  if (m.includes("nothing to copy")) return "Rien à reprendre sur ce document (tout est déjà livré ou aucune ligne ne convient)"
  if (m.includes("documents: not found")) return "Document introuvable"
  if (m.includes("not in the company's tenant")) return "Ce contact n'appartient pas au groupe de la société"
  if (m.includes("not in this company's catalogue")) return "Cet article n'est pas dans le catalogue de la société"
  if (m.includes("packaging belongs to another article")) return "Ce conditionnement appartient à un autre article"
  if (m.includes("is not kept in stock")) return "Cet article n'est pas stocké (service ou frais) : il ne va pas sur un bon de livraison"
  const before = m.match(/documents: the date (\S+) is before the last issued (\S+) \((\S+)\)/)
  if (before) return `La date ${before[1]} est antérieure au dernier document émis (${before[2]}, ${before[3]})`
  const stock = m.match(/stock: (.+) already has a movement on (\S+) \(after (\S+)\)/)
  if (stock) return `${stock[1]} a déjà un mouvement de stock au ${stock[2]} : la date du document ne peut pas être antérieure`
  return null
}
