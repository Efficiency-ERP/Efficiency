// Turns a database error into a sentence the user can act on.
export function errorMessage(err: unknown, fallback = "L'enregistrement a échoué"): string {
  const e = err as { code?: string; message?: string; details?: string } | null
  if (!e) return fallback
  if (e.code === "23505") {
    if (e.message?.includes("documents_supplier_number_key")) return "Ce numéro de facture fournisseur est déjà enregistré"
    if (e.message?.includes("supplier_article_refs")) return "Ce code ou ce libellé est déjà relié à un article pour ce fournisseur"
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

// Messages raised by the document functions and triggers (slices 2 to 4).
function documentErrorMessage(message: string | undefined): string | null {
  if (!message) return null
  const m = message
  // files (checked first: "cannot be changed" also appears below)
  if (m.includes("the file of an issued document is kept")) return "Le fichier d'un document émis ou annulé est conservé"
  if (m.includes("attachments: a file cannot be changed")) return "Un fichier ne se modifie pas : ajoutez-en un autre"
  if (m.includes("the company of a file changes only while it has no document")) return "La société d'un fichier ne se change que tant qu'il n'est joint à aucun document"
  if (m.includes("a file is stored in the folder of the person who adds it")) return "Ce fichier n'a pas pu être enregistré sous votre nom : reconnectez-vous et ajoutez-le à nouveau"
  if (m.includes("the file and the document must be in the same company")) return "Le fichier et le document doivent être de la même société"
  if (m.includes("choose a contact before issuing")) return "Choisissez un contact avant de continuer"
  if (m.includes("add at least one line before issuing")) return "Ajoutez au moins une ligne avant d'émettre le document"
  if (m.includes("only a draft can be issued")) return "Seul un brouillon peut être émis"
  if (m.includes("only a draft can be deleted")) return "Seul un brouillon peut être supprimé"
  if (m.includes("cannot be changed")) return "Un document émis ou annulé ne peut plus être modifié"
  if (m.includes("documents: already cancelled")) return "Ce document est déjà annulé"
  if (m.includes("a draft is deleted, not cancelled")) return "Un brouillon se supprime, il ne s'annule pas"
  if (m.includes("cancel the delivery notes of this order first")) return "Annulez d'abord les bons de livraison de cette commande"
  if (m.includes("only an issued document can be continued")) return "Seul un document émis peut être poursuivi"
  if (m.includes("nothing to copy")) return "Rien à reprendre sur ce document (tout est déjà livré ou reçu, ou aucune ligne ne convient)"
  // slice 3: invoices and notes
  if (m.includes("choose what to invoice")) return "Choisissez les documents à facturer"
  if (m.includes("only issued documents can be invoiced")) return "Seuls des documents émis peuvent être facturés"
  if (m.includes("one invoice is for one company and one customer")) return "Une facture concerne une seule société et un seul contact"
  if (m.includes("only quotes, orders and delivery notes can be invoiced")) return "Seuls les devis, commandes, bons de livraison et réceptions se facturent"
  if (m.includes("nothing left to invoice")) return "Rien à facturer : tout est déjà facturé ou retourné"
  if (m.includes("only an issued invoice can be corrected")) return "Seule une facture émise peut être corrigée"
  if (m.includes("a credit or debit note corrects an issued invoice")) return "Un avoir ou une note de débit corrige une facture émise"
  if (m.includes("credit notes cannot exceed")) return "Les avoirs ne peuvent pas dépasser la facture et ses notes de débit"
  if (m.includes("part of this invoice is already delivered")) return "Une partie de cette facture est déjà livrée : livrez le reste depuis sa commande"
  if (m.includes("an issued invoice cannot be cancelled")) return "Une facture émise ne s'annule pas : faites un avoir"
  if (m.includes("this document is invoiced")) return "Ce document est facturé : corrigez la facture par un avoir"
  if (m.includes("a draft invoice includes this document")) return "Une facture brouillon contient ce document : supprimez-la d'abord"
  // slice 4: purchases
  if (m.includes("only an issued order can be closed or reopened")) return "Seule une commande émise peut être clôturée ou rouverte"
  if (m.includes("issue or delete the draft made from this order first")) return "Validez ou supprimez d'abord le brouillon créé depuis cette commande"
  if (m.includes("nothing was delivered on this order")) return "Rien n'a été livré ni reçu sur cette commande : annulez-la"
  if (m.includes("this order is closed")) return "Cette commande est clôturée : rouvrez-la d'abord"
  const supplierNumber = m.match(/this supplier number is already recorded as (\S+)/)
  if (supplierNumber) return `Ce numéro de facture fournisseur est déjà enregistré : ${supplierNumber[1]}`
  if (m.includes("cancel the receipts of this order first")) return "Annulez d'abord les réceptions de cette commande"
  if (m.includes("cancel or delete the notes of this invoice first")) return "Annulez ou supprimez d'abord les avoirs et notes de débit de cette facture"
  if (m.includes("sales and purchases are not invoiced together")) return "Les ventes et les achats ne se facturent pas ensemble"
  const invoiced = m.match(/documents: (\S+) is already invoiced/)
  if (invoiced) return `${invoiced[1]} est déjà facturé`
  if (m.includes("documents: not found")) return "Document introuvable"
  if (m.includes("not in the company's tenant")) return "Ce contact n'appartient pas au groupe de la société"
  if (m.includes("not in this company's catalogue")) return "Cet article n'est pas dans le catalogue de la société"
  if (m.includes("packaging belongs to another article")) return "Ce conditionnement appartient à un autre article"
  if (m.includes("is not kept in stock")) return "Cet article n'est pas stocké (service ou frais) : il ne va pas sur un bon de livraison ou de réception"
  const before = m.match(/documents: the date (\S+) is before the last issued (\S+) \((\S+)\)/)
  if (before) return `La date ${before[1]} est antérieure au dernier document émis (${before[2]}, ${before[3]})`
  const stock = m.match(/stock: (.+) already has a movement on (\S+) \(after (\S+)\)/)
  if (stock) return `${stock[1]} a déjà un mouvement de stock au ${stock[2]} : la date du document ne peut pas être antérieure`
  return null
}
