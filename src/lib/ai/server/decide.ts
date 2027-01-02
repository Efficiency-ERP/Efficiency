import "server-only"
// What was read, matched with the company's records: exact matches by the app,
// closed questions to the decision model for the rest.
import type { DecisionInputPart } from "openai/resources/decisions"
import {
  compactKey, decisionPick, documentFromReferences, exactPick, noPick, normalizeLabel,
  packagingFromText, sameTaxId, similarity, single, type PackagingRef,
} from "../match"
import {
  HIGH, MEDIUM, type LineDecision, type LineNature, type ReadDocument, type ReadingResult,
  type ReadingType, type ReadLine, type ReadPick,
} from "../reading"
import { choiceOf, decideAll, technicalError, type AiClient, type Answer, type Question, type Usage } from "./openai"

const ALL_CANDIDATES = 40
const CLOSEST_ARTICLES = 25
const CLOSEST_CONTACTS = 15
const RECENT_DOCUMENTS = 20
const NONE = "aucun"

export type OwnCompany = {
  organization_id: string
  tenant_id: string
  contact_id: string
  names: string[]                    // legal and display name
  tax_id: string | null
}

export type Companies = { current: OwnCompany; others: OwnCompany[] }   // the company matched for, and the user's others
export type CatalogueContact = { id: string; legal_name: string; display_name: string; tax_id: string | null }
export type CatalogueArticle = { id: string; code: string; name: string; unit: string | null }
export type SupplierRef = { article_id: string; supplier_code: string | null; raw_label: string | null; normalized_label: string | null }
export type OpenDocument = {
  id: string
  number: string | null
  external_number: string | null
  date: string
  total: number | null
  lines: { article_id: string | null; description: string }[]
}

export type Catalogue = {
  contacts(): Promise<CatalogueContact[]>
  articles(): Promise<CatalogueArticle[]>
  barcodes(): Promise<{ article_id: string; barcode: string }[]>
  refs(contactId: string): Promise<SupplierRef[]>
  packagings(articleIds: string[]): Promise<(PackagingRef & { article_id: string })[]>
  openDocuments(contactId: string, kinds: ("order" | "receipt")[]): Promise<OpenDocument[]>
}

// The answers of the sorting step about who the document is from and for.
export type Parties = { issuedByUs: number | null; addressedToUs: number | null }

export type Matching = Pick<ReadingResult, "issued_by_us" | "addressed_to" | "contact" | "lines" | "source">

export type MatchInput = {
  ai: AiClient
  usage: Usage
  doc: ReadDocument
  type: ReadingType | null
  parties: Parties
  companies: Companies
  catalogue: Catalogue
  onError?: () => void               // a step failed: its choices are left empty
}

// The issuer is this company: by tax id, or by name when one of the two has none.
export function isOwnIssuer(doc: ReadDocument, own: OwnCompany): boolean {
  const { tax_id, name } = doc.issuer
  if (tax_id && own.tax_id) return sameTaxId(tax_id, own.tax_id)
  const printed = normalizeLabel(name)
  return !!printed && own.names.some((n) => normalizeLabel(n) === printed)
}

function addressedTo(doc: ReadDocument, companies: Companies, predicate: number | null): Matching["addressed_to"] {
  const taxId = doc.recipient.tax_id
  if (sameTaxId(taxId, companies.current.tax_id)) return null
  const other = companies.others.find((o) => sameTaxId(taxId, o.tax_id))
  if (other) return { organization_id: other.organization_id, probability: 1 }
  // A readable tax id that is none of ours settles it.
  if (compactKey(taxId) && companies.current.tax_id) return { organization_id: null, probability: 1 }
  if (predicate !== null && predicate < 0.4) return { organization_id: null, probability: 1 - predicate }
  return null
}

const lineText = (l: ReadLine, i: number) =>
  `Line ${i + 1} of the document (code ${JSON.stringify(l.code)}, label ${JSON.stringify(l.label)}, `
  + `unit ${JSON.stringify(l.unit)}, quantity ${l.quantity}, unit price ${l.unit_price})`

// A choice question, with the ids behind its short values.
function choiceQuestion(
  instructions: string, prefix: string, options: { id: string; description: string }[],
  none: string, noneValue = NONE,
): { question: Question; read: (answer: Answer | null) => ReadPick } {
  const ids = new Map(options.map((o, i) => [`${prefix}${i + 1}`, o.id]))
  return {
    question: {
      type: "choice",
      instructions,
      choices: [
        ...options.map((o, i) => ({ value: `${prefix}${i + 1}`, description: o.description })),
        { value: noneValue, description: none },
      ],
    },
    read: (answer) => {
      const probabilities = choiceOf(answer)
      if (!probabilities) return noPick()
      return decisionPick(probabilities.map((p) => ({ id: ids.get(p.value) ?? null, probability: p.probability })))
    },
  }
}

async function matchContact(input: MatchInput, content: DecisionInputPart[]): Promise<ReadPick> {
  const { doc, companies, catalogue } = input
  const { name, tax_id } = doc.issuer
  if (!name && !tax_id) return noPick()
  const ours = new Set([companies.current, ...companies.others].map((c) => c.contact_id))
  const contacts = (await catalogue.contacts()).filter((c) => !ours.has(c.id))
  if (contacts.length === 0) return noPick()

  const byTaxId = single(contacts.filter((c) => sameTaxId(c.tax_id, tax_id)).map((c) => c.id))
  if (byTaxId) return exactPick(byTaxId)
  const printed = normalizeLabel(name)
  if (printed) {
    const byName = single(contacts
      .filter((c) => normalizeLabel(c.legal_name) === printed || normalizeLabel(c.display_name) === printed)
      .map((c) => c.id))
    if (byName) return exactPick(byName)
  }

  const closest = contacts
    .map((c) => ({ c, score: Math.max(similarity(name, c.legal_name), similarity(name, c.display_name)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, CLOSEST_CONTACTS)
  const { question, read } = choiceQuestion(
    `Which of our contacts is the issuer of the document (name ${JSON.stringify(name)}, tax id ${JSON.stringify(tax_id)})?`,
    "c",
    closest.map(({ c }) => ({
      id: c.id,
      description: `${c.legal_name}${c.display_name !== c.legal_name ? ` (${c.display_name})` : ""}`
        + (c.tax_id ? ` — tax id ${c.tax_id}` : ""),
    })),
    "None of these contacts is the issuer",
  )
  const [answer] = await decideAll(input.ai, input.usage, content, [question], input.onError)
  return read(answer)
}

// The article a line names without doubt: the supplier's code or wording, a barcode, or our
// own code on a customer's order. On a supplier's paper a code equal to ours is a coincidence.
function exactArticle(
  line: ReadLine, articles: CatalogueArticle[], refs: SupplierRef[], barcodes: { article_id: string; barcode: string }[],
  theirPaper: boolean,
): string | null {
  const code = line.code?.toLowerCase() ?? null
  const label = normalizeLabel(line.label)
  if (code) {
    const bySupplierCode = single(refs.filter((r) => r.supplier_code?.trim().toLowerCase() === code).map((r) => r.article_id))
    if (bySupplierCode) return bySupplierCode
  }
  if (label) {
    const byWording = single(refs.filter((r) => r.normalized_label === label).map((r) => r.article_id))
    if (byWording) return byWording
  }
  if (!code) return null
  const byOurCode = theirPaper ? null : single(articles.filter((a) => a.code?.toLowerCase() === code).map((a) => a.id))
  return byOurCode
    ?? single(barcodes.filter((b) => b.barcode.toLowerCase() === code).map((b) => b.article_id))
}

function closestArticles(line: ReadLine, articles: CatalogueArticle[], wordings: Map<string, string[]>): CatalogueArticle[] {
  if (articles.length <= ALL_CANDIDATES) return articles
  return articles
    .map((a) => ({
      a,
      score: Math.max(
        similarity(line.label, a.name),
        similarity(line.code, a.code),
        ...(wordings.get(a.id) ?? []).map((w) => similarity(line.label, w)),
      ),
    }))
    .sort((x, y) => y.score - x.score)
    .slice(0, CLOSEST_ARTICLES)
    .map((x) => x.a)
}

const NATURES: { value: LineNature; description: string }[] = [
  { value: "goods", description: "A physical product bought or sold, that can be kept in stock" },
  { value: "service", description: "A service: work, transport, rent, subscription, fees" },
  { value: "crate", description: "A returnable crate or packaging deposit" },
  { value: "expense", description: "A small running cost that is not stocked: meal, fuel, office supplies" },
]

type Pending = { questions: Question[]; apply: ((answer: Answer | null) => void)[] }
const ask = (pending: Pending, question: Question, apply: (answer: Answer | null) => void) => {
  pending.questions.push(question)
  pending.apply.push(apply)
}
const run = async (input: MatchInput, content: DecisionInputPart[], pending: Pending) => {
  const answers = await decideAll(input.ai, input.usage, content, pending.questions, input.onError)
  pending.apply.forEach((apply, i) => apply(answers[i]))
}

const emptyLine = (): LineDecision => ({ nature: null, article: noPick(), packaging: noPick() })

export async function matchDocument(input: MatchInput): Promise<Matching> {
  const { doc, type, companies, catalogue, parties } = input
  const content: DecisionInputPart[] = [{ type: "input_json", data: doc }]
  // Two readable tax ids settle it; without them the decision model may say so.
  const taxIdsKnown = !!compactKey(doc.issuer.tax_id) && !!companies.current.tax_id
  const issuedByUs = isOwnIssuer(doc, companies.current) || (!taxIdsKnown && (parties.issuedByUs ?? 0) >= HIGH)
  const result: Matching = {
    issued_by_us: issuedByUs,
    addressed_to: addressedTo(doc, companies, parties.addressedToUs),
    contact: noPick(),
    lines: doc.lines.map(emptyLine),
    source: noPick(),
  }
  // Each step may fail without losing the others.
  const step = async (name: string, work: () => Promise<void>) => {
    try {
      await work()
    } catch (error) {
      console.error(`ai matching, ${name} failed:`, technicalError(error))
      input.onError?.()
    }
  }

  await step("contact", async () => { result.contact = await matchContact(input, content) })
  const contactId = result.contact.id
  const purchase = type !== null && (type === "receipt" || type.startsWith("purchase_"))

  let articles: CatalogueArticle[] = []
  const first: Pending = { questions: [], apply: [] }

  await step("articles", async () => {
    if (doc.lines.length === 0) return
    articles = await catalogue.articles()
    const active = new Set(articles.map((a) => a.id))
    const [barcodes, allRefs] = await Promise.all([
      catalogue.barcodes(),
      contactId ? catalogue.refs(contactId) : Promise.resolve([]),
    ])
    const refs = allRefs.filter((r) => active.has(r.article_id))
    const wordings = new Map<string, string[]>()
    for (const r of refs) {
      const known = [r.supplier_code, r.raw_label].filter(Boolean).join(" ")
      if (known) wordings.set(r.article_id, [...(wordings.get(r.article_id) ?? []), known])
    }
    doc.lines.forEach((line, i) => {
      const exact = exactArticle(line, articles, purchase ? refs : [], barcodes.filter((b) => active.has(b.article_id)), type !== "order")
      if (exact) {
        result.lines[i].article = exactPick(exact)
        return
      }
      ask(first, {
        type: "choice",
        instructions: `${lineText(line, i)}: what kind of line is it?`,
        choices: NATURES,
      }, (answer) => {
        const top = choiceOf(answer)?.[0]
        if (top) result.lines[i].nature = { value: top.value as LineNature, probability: top.probability }
      })
      const candidates = closestArticles(line, articles, wordings)
      if (candidates.length === 0) return
      const { question, read } = choiceQuestion(
        `${lineText(line, i)}: which article of our list is it?`,
        "a",
        candidates.map((a) => {
          const known = wordings.get(a.id)?.slice(0, 3).join("; ")
          return { id: a.id, description: `${a.code} — ${a.name}${known ? ` (wording known: ${known})` : ""}` }
        }),
        "None of these articles",
      )
      ask(first, question, (answer) => { result.lines[i].article = read(answer) })
    })
  })

  await step("source", async () => {
    const kinds: ("order" | "receipt")[] = type === "purchase_invoice" ? ["order", "receipt"] : type === "receipt" ? ["order"] : []
    if (!contactId || kinds.length === 0) return
    const open = await catalogue.openDocuments(contactId, kinds)
    if (open.length === 0) return
    const exact = documentFromReferences(doc.references, open)
    if (exact) {
      result.source = exactPick(exact)
      return
    }
    const names = new Map(articles.map((a) => [a.id, a.name]))
    const recent = [...open].sort((a, b) => b.date.localeCompare(a.date)).slice(0, RECENT_DOCUMENTS)
    const { question, read } = choiceQuestion(
      "Which of our open orders or receipts with this supplier does the document follow?",
      "d",
      recent.map((d) => ({
        id: d.id,
        description: [
          [d.number, d.external_number].filter(Boolean).join(" / "),
          d.date,
          d.total === null ? "" : `total ${d.total}`,
          d.lines.slice(0, 15).map((l) => (l.article_id && names.get(l.article_id)) || l.description).join(", "),
        ].filter(Boolean).join(" — "),
      })),
      "None of these documents",
    )
    ask(first, question, (answer) => { result.source = read(answer) })
  })

  await step("decisions", () => run(input, content, first))

  await step("packagings", async () => {
    const chosen = result.lines.flatMap((l) => (l.article.id && l.article.probability >= MEDIUM ? [l.article.id] : []))
    if (chosen.length === 0) return
    const packagings = await catalogue.packagings([...new Set(chosen)])
    const second: Pending = { questions: [], apply: [] }
    doc.lines.forEach((line, i) => {
      const articleId = result.lines[i].article.id
      const own = packagings.filter((p) => p.article_id === articleId)
      if (own.length === 0) return
      const exact = packagingFromText(line.unit, line.label, own)
      if (exact) {
        result.lines[i].packaging = exactPick(exact)
        return
      }
      const unit = articles.find((a) => a.id === articleId)?.unit
      const { question, read } = choiceQuestion(
        `${lineText(line, i)}: in which packaging is its quantity counted?`,
        "p",
        own.slice(0, 254).map((p) => ({ id: p.id, description: `${p.name} (${p.units_per_package} units)` })),
        `The base unit${unit ? ` (${unit})` : ""}, one by one`,
        "base",
      )
      ask(second, question, (answer) => { result.lines[i].packaging = read(answer) })
    })
    await run(input, content, second)
  })

  return result
}
