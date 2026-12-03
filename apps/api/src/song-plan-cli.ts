import { readFile } from 'node:fs/promises'
import { connectDatabase } from './database.ts'
import { applySongPlan, type PlanOutcome, type PlanStep } from './song-plan.js'

const help = 'Usage: pnpm --filter @plan-lyrics/api db:apply-song-plan <plan.json> [--aplicar]\nApplies a JSON array of song steps (see src/song-plan.ts) in one transaction. Without --aplicar it only simulates: nothing is written. With any problem nothing is written either.\nSupply DATABASE_URL in the environment. No dotenv files are loaded. Lyrics are never printed.\nExit codes: 0 success/help, 1 database or file failure or a plan with problems, 2 invalid input/config.\n'
const titles: Record<PlanOutcome, string> = { created: 'Creados', updated: 'Actualizados', deleted: 'Eliminados', missing: 'No encontrados', collision: 'Chocan con otro canto', 'in-use': 'En uso (no se eliminan)', invalid: 'Inválidos' }
const invalid = () => {
  process.stderr.write('Invalid input or configuration. Use --help.\n')
  process.exitCode = 2
}
function validDatabaseUrl(value: string | undefined): value is string {
  try {
    const url = new URL(value ?? '')
    return ['postgres:', 'postgresql:'].includes(url.protocol) && Boolean(url.hostname && url.pathname.length > 1)
  } catch { return false }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === '--help') { process.stdout.write(help); return }
  const apply = args.includes('--aplicar')
  const files = args.filter(arg => arg !== '--aplicar')
  if (files.length !== 1 || files[0]!.startsWith('--') || !validDatabaseUrl(process.env.DATABASE_URL)) { invalid(); return }
  let steps: PlanStep[]
  try {
    steps = JSON.parse(await readFile(files[0]!, 'utf8')) as PlanStep[]
    if (!Array.isArray(steps)) throw new Error()
  } catch {
    process.stderr.write('The plan could not be read.\n')
    process.exitCode = 1
    return
  }
  const db = connectDatabase(process.env.DATABASE_URL)
  try {
    const report = await applySongPlan(db, steps, apply)
    process.stdout.write(`${report.applied ? 'Aplicado' : apply ? 'No se aplicó nada: el plan tiene problemas' : 'Simulacro (no se escribió nada)'}: ${steps.length} pasos\n`)
    for (const outcome of Object.keys(titles) as PlanOutcome[]) {
      const rows = report.steps.filter(step => step.outcome === outcome)
      if (rows.length) process.stdout.write(`\n${titles[outcome]} (${rows.length}):\n${rows.map(row => `  ${row.label}`).join('\n')}\n`)
    }
    if (apply && !report.applied) process.exitCode = 1
    if (!apply) process.stdout.write('\nPara escribir, repite el comando con --aplicar.\n')
  } catch {
    process.stderr.write('Plan unavailable.\n')
    process.exitCode = 1
  } finally {
    await db.$disconnect().catch(() => {})
  }
}
// No dotenv loader and no raw exception output: errors may carry connection details.
await main().catch(() => {
  process.stderr.write('Plan unavailable.\n')
  process.exitCode = 1
})
