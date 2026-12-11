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
  if (e.code === "42501") return "Vous n'avez pas le droit de faire cette modification"
  if (e.code === "23503") return "Cet élément est utilisé ailleurs et ne peut pas être supprimé"
  return e.message || fallback
}
