import { connectDatabase } from './database.ts'
import { mergePeople } from './merge-people.js'

const help = 'Usage: pnpm --filter @plan-lyrics/api db:merge-people [--aplicar]\nMerges the people that were created more than once (same e-mail, or same name when an e-mail is missing) into one: the one with a login, else the oldest. Their churches, services, assignments and rotations move to it.\nGroups with two logins, or whose members cannot be proved to be the same person (different e-mails), are listed and left alone.\nWithout --aplicar it only simulates: nothing is written. Supply DATABASE_URL in the environment. No dotenv files are loaded.\nNames and e-mails are printed so you can check each group before using --aplicar.\nExit codes: 0 success/help, 1 database failure, 2 invalid input/config.\n'
const valid = (value: string | undefined): value is string => {
  try {
    const url = new URL(value ?? '')
    return ['postgres:', 'postgresql:'].includes(url.protocol) && Boolean(url.hostname && url.pathname.length > 1)
  } catch { return false }
}
const label = (person: { name: string; email: string | null }) => `${person.name}${person.email ? ` <${person.email}>` : ''}`

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === '--help') { process.stdout.write(help); return }
  if (args.some(arg => arg !== '--aplicar') || !valid(process.env.DATABASE_URL)) {
    process.stderr.write('Invalid input or configuration. Use --help.\n')
    process.exitCode = 2
    return
  }
  const apply = args.includes('--aplicar')
  const db = connectDatabase(process.env.DATABASE_URL)
  try {
    const report = await mergePeople(db, apply)
    process.stdout.write(`${apply ? 'Aplicado' : 'Simulacro (no se escribió nada)'}: ${report.merged.length} grupos fusionados, ${report.skipped.length} omitidos\n`)
    for (const group of report.merged) process.stdout.write(`  se queda ${label(group.keep)}  <-  ${group.removed.map(label).join(', ')}\n`)
    for (const group of report.skipped) process.stdout.write(`  omitido (${{ 'two-accounts': 'más de una cuenta', ambiguous: 'ambiguo', 'directs-and-preaches': 'quedaría dirigiendo y predicando el mismo servicio' }[group.reason]}): ${group.people.map(label).join(', ')}\n`)
    if (!apply) process.stdout.write('\nPara escribir, repite el comando con --aplicar.\n')
  } catch {
    process.stderr.write('Merge unavailable.\n')
    process.exitCode = 1
  } finally {
    await db.$disconnect().catch(() => {})
  }
}
// No dotenv loader and no raw exception output: errors may carry connection details.
await main().catch(() => {
  process.stderr.write('Merge unavailable.\n')
  process.exitCode = 1
})
