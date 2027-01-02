import "server-only"
// Reading one file: sort it, copy what is printed, match it, check it.
import type { DecisionInputPart } from "openai/resources/decisions"
import type { ResponseInputContent } from "openai/resources/responses/responses"
import { extractText, getDocumentProxy } from "unpdf"
import { noPick, typeFromTitle } from "../match"
import { MEDIUM, type OpenedFrom, type ReadDocument, type ReadingResult, type ReadingType, type UnusableReason } from "../reading"
import { runChecks } from "./checks"
import { findCompany, matchFor, unmatched } from "./company"
import type { Catalogue, OwnCompany, Parties } from "./decide"
import { normalizeDocument, READ_INSTRUCTIONS, READ_SCHEMA } from "./document"
import { addUsage, choiceOf, decide, predicateOf, technicalError, type AiClient, type Question, type Usage } from "./openai"

export const MAX_PAGES = 20
const SORT_TEXT_LIMIT = 20_000

// A failure with the technical code kept in the database and the sentence shown to the user.
export class ReadFailure extends Error {
  sentence: string
  constructor(code: string, sentence: string) {
    super(code)
    this.name = "ReadFailure"
    this.sentence = sentence
  }
}

const UNREADABLE_PDF = "Ce PDF est illisible ou endommagé."
export const FAILED_SENTENCE = "La lecture a échoué. Réessayez dans quelques instants."

export type PdfContent = { pages: number; text: string }

export async function openPdf(bytes: Uint8Array): Promise<PdfContent> {
  const pdf = await getDocumentProxy(bytes.slice())   // a copy: pdf.js takes the buffer
  try {
    if (pdf.numPages > MAX_PAGES) return { pages: pdf.numPages, text: "" }
    const { text } = await extractText(pdf, { mergePages: false })
    return { pages: pdf.numPages, text: text.join("\n") }
  } finally {
    await pdf.loadingTask.destroy()
  }
}

export type ReadDeps = {
  ai: AiClient
  model: string
  usage: Usage
  companies: OwnCompany[]                                 // where the user may write
  fileOrganizationId: string | null                       // the company the file was added in
  openedFrom?: OpenedFrom
  catalogueFor: (company: OwnCompany) => Catalogue
  onCompany: (company: OwnCompany) => Promise<void>       // the company is known: before matching
  onPages: (pages: number) => Promise<void>    // called once, before anything can fail
}

export type ReadOutcome = { status: "done" | "unusable"; result: ReadingResult }

type TypeProbability = { value: string; probability: number }

type Sorted = {
  unusable: UnusableReason | null
  stop: boolean
  types: TypeProbability[]          // best first
  parties: Parties
}

const TYPES: { value: ReadingType; description: string }[] = [
  { value: "purchase_invoice", description: "Invoice a supplier sent us" },
  { value: "receipt", description: "Delivery note from a supplier, for goods delivered to us" },
  { value: "purchase_quote", description: "Quote (devis, proforma) a supplier sent us" },
  { value: "purchase_credit_note", description: "Credit note (avoir) a supplier sent us" },
  { value: "order", description: "Customer's order: a purchase order addressed to us" },
  { value: "expense", description: "Till ticket or small expense: restaurant, fuel, taxi, supplies" },
  { value: "other", description: "Anything else: contract, bank statement, letter, form..." },
]

// What the tab the window was opened from allows, the default first.
const OPENED_FROM: Record<OpenedFrom, ReadingType[]> = {
  sale: ["order"],
  purchase: ["purchase_invoice", "receipt", "purchase_quote", "purchase_credit_note", "expense"],
}

// The sorting decides when it is sure enough, then the printed title, then the tab.
function pickType(probabilities: TypeProbability[], title: string | null, openedFrom?: OpenedFrom): ReadingResult["type"] {
  const top = probabilities[0]
  if (!top || top.probability < MEDIUM) {
    const named = typeFromTitle(title)
    if (named) return { value: named, probability: 1, by: "title" }
  }
  if ((!top || top.probability < MEDIUM) && openedFrom) {
    const allowed = OPENED_FROM[openedFrom]
    const best = probabilities.find((p) => allowed.includes(p.value as ReadingType))
    return {
      value: (best?.value as ReadingType | undefined) ?? allowed[0],
      probability: best?.probability ?? 0,
      by: "opened_from",
    }
  }
  return top ? { value: top.value as ReadingType, probability: top.probability, by: "decision" } : null
}

const usList = (companies: OwnCompany[]) => {
  const list = companies.slice(0, 50)
    .map((c) => `${JSON.stringify(c.names[0] ?? "")}${c.tax_id ? ` (tax id ${JSON.stringify(c.tax_id)})` : ""}`)
    .join("; ")
  return `We are one of these companies: ${list}.`
}

const typeQuestion = (us: string): Question => ({
  type: "choice",
  instructions: `What is this document, from our point of view? ${us} A customer order is a purchase order addressed to us.`,
  choices: TYPES,
})

async function sortDocument(deps: ReadDeps, content: DecisionInputPart[]): Promise<Sorted> {
  const us = usList(deps.companies)
  const questions: Question[] = [
    {
      type: "choice",
      instructions: "Can this file be used?",
      choices: [
        { value: "business_document", description: "A business document that can be read" },
        { value: "unreadable", description: "Too blurred, dark, cut or empty to be read" },
        { value: "not_business", description: "Not a business document: a photo of something else, personal content" },
      ],
    },
    typeQuestion(us),
    { type: "predicate", instructions: `${us} This document was issued (written and sent) by us.` },
    { type: "predicate", instructions: `${us} This document is addressed to us.` },
  ]
  const [usable, type, issued, addressed] = await decide(deps.ai, deps.usage, content, questions)

  const use = choiceOf(usable)?.[0]
  const types = choiceOf(type) ?? []
  const parties = { issuedByUs: predicateOf(issued), addressedToUs: predicateOf(addressed) }
  if (use && use.value !== "business_document" && use.probability >= MEDIUM) {
    return { unusable: use.value as UnusableReason, stop: true, types: [], parties }
  }
  return {
    unusable: null,
    stop: types[0]?.value === "other" && types[0].probability >= MEDIUM,
    types,
    parties,
  }
}

async function copyDocument(deps: ReadDeps, mime: string, dataUrl: string): Promise<ReadDocument> {
  const file: ResponseInputContent = mime === "application/pdf"
    ? { type: "input_file", filename: "document.pdf", file_data: dataUrl }
    : { type: "input_image", image_url: dataUrl, detail: "high" }
  const response = await deps.ai.responses.create({
    model: deps.model,
    store: false,
    instructions: READ_INSTRUCTIONS,
    input: [{ role: "user", content: [file] }],
    text: { format: { type: "json_schema", name: "read_document", strict: true, schema: READ_SCHEMA } },
  })
  addUsage(deps.usage, deps.model, response.usage)

  const fail = (code: string) => new ReadFailure(code, FAILED_SENTENCE)
  if (response.status && response.status !== "completed") {
    throw fail(`read ${response.status} ${response.incomplete_details?.reason ?? ""}`.trim())
  }
  if (response.output.some((o) => o.type === "message" && o.content.some((c) => c.type === "refusal"))) {
    throw fail("read refusal")
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(response.output_text)
  } catch {
    throw fail("read invalid json")
  }
  const doc = normalizeDocument(parsed)
  if (!doc) throw fail("read unexpected shape")
  return doc
}

// A photo gives little to sort from: when its type is not clear, asked once more from
// what was read. A failure keeps the first answer.
async function sortAgain(deps: ReadDeps, doc: ReadDocument, types: TypeProbability[]): Promise<TypeProbability[]> {
  if ((types[0]?.probability ?? 0) >= MEDIUM || typeFromTitle(doc.title)) return types
  try {
    const [answer] = await decide(deps.ai, deps.usage, [{ type: "input_json", data: doc }], [typeQuestion(usList(deps.companies))])
    const again = choiceOf(answer) ?? []
    return (again[0]?.probability ?? 0) > (types[0]?.probability ?? 0) ? again : types
  } catch (error) {
    console.error("ai sorting again failed:", technicalError(error))
    return types
  }
}

function stopped(sorted: Sorted): ReadOutcome {
  return {
    status: "unusable",
    result: {
      version: 2, unusable: sorted.unusable, type: pickType(sorted.types, null), company: noPick(), issued_by_us: false, addressed_to: null,
      document: null, contact: noPick(), lines: [], source: noPick(), checks: [],
    },
  }
}

export async function readFile(file: { bytes: Uint8Array; mime: string }, deps: ReadDeps): Promise<ReadOutcome> {
  let pdfText: string | null = null    // null: no text (image or scan)

  if (file.mime === "application/pdf") {
    let pdf: PdfContent
    try {
      pdf = await openPdf(file.bytes)
    } catch (error) {
      await deps.onPages(1)
      const locked = (error as { name?: string })?.name === "PasswordException"
      throw new ReadFailure(
        locked ? "pdf password" : `pdf ${technicalError(error)}`,
        locked ? "Ce PDF est protégé par un mot de passe." : UNREADABLE_PDF,
      )
    }
    await deps.onPages(pdf.pages)
    if (pdf.pages > MAX_PAGES) throw new ReadFailure("too many pages", `Trop de pages (${MAX_PAGES} maximum).`)
    if ((pdf.text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 40) pdfText = pdf.text
  } else {
    await deps.onPages(1)
  }

  const dataUrl = `data:${file.mime};base64,${Buffer.from(file.bytes).toString("base64")}`
  const scanned = file.mime === "application/pdf" && pdfText === null

  let sorted: Sorted | null = null
  if (!scanned) {
    sorted = await sortDocument(deps, [pdfText !== null
      ? { type: "input_text", text: pdfText.slice(0, SORT_TEXT_LIMIT) }
      : { type: "input_image", image_url: dataUrl }])
    if (sorted.stop) return stopped(sorted)
  }

  const doc = await copyDocument(deps, file.mime, dataUrl)

  // A scanned PDF cannot be sent to the decision model: sorted from what was read.
  if (!sorted) {
    try {
      sorted = await sortDocument(deps, [{ type: "input_json", data: doc }])
    } catch (error) {
      console.error("ai sorting failed:", technicalError(error))
      sorted = {
        unusable: null, stop: false, types: [], parties: { issuedByUs: null, addressedToUs: null },
      }
    }
    if (sorted.stop) return stopped(sorted)
  } else {
    sorted.types = await sortAgain(deps, doc, sorted.types)
  }
  const type = pickType(sorted.types, doc.title, deps.openedFrom)

  const company = await findCompany(doc, deps.companies, deps.fileOrganizationId, deps.ai, deps.usage)
  const own = deps.companies.find((c) => c.organization_id === company.id)
  let matching
  if (own) {
    await deps.onCompany(own)
    matching = await matchFor({
      ai: deps.ai, usage: deps.usage, doc, type: type?.value ?? null, parties: sorted.parties,
      companies: deps.companies, company: own, catalogue: deps.catalogueFor(own),
    })
  } else {
    matching = unmatched(doc, deps.companies, sorted.parties)
  }

  return {
    status: "done",
    result: { version: 2, unusable: null, type, company, document: doc, ...matching, checks: runChecks(doc, pdfText) },
  }
}
