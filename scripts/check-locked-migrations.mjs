// Locked migrations: a slice's migration never changes once the slice is
// locked (see docs/slices/). This check runs before every build and fails
// if a locked file was edited, renamed or removed.
// To change a locked slice: add a NEW migration file instead, and record it
// in that slice's doc under "Changes after lock".
import { createHash } from "node:crypto"
import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"

const dir = "supabase/migrations"
const lines = readFileSync(join(dir, "locked.sha256"), "utf8").split("\n").filter((l) => l.trim())
const problems = []
for (const line of lines) {
  const [hash, file] = line.trim().split(/\s+\*?/)
  const path = join(dir, file)
  if (!existsSync(path)) { problems.push(`${file}: missing`); continue }
  const actual = createHash("sha256").update(readFileSync(path)).digest("hex")
  if (actual !== hash) problems.push(`${file}: changed (locked)`)
}
if (problems.length) {
  console.error("Locked migrations were modified:\n  " + problems.join("\n  ") +
    "\nA locked slice is never edited: add a new migration file and record it in docs/slices/.")
  process.exit(1)
}
console.log(`Locked migrations OK (${lines.length})`)
