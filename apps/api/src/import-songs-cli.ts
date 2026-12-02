import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { connectDatabase } from './database.ts'
import { importSongs, type ImportFile } from './import-songs.js'

const help = 'Usage: pnpm --filter @plan-lyrics/api db:import-songs <folder> [--aplicar]\nReads the .cho files of <folder> and imports them as unpublished lyrics. Without --aplicar it only simulates: nothing is written.\nSupply DATABASE_URL in the environment. No dotenv files are loaded. Lyrics are never printed.\nExit codes: 0 success/help, 1 database or file failure, 2 invalid input/config.\n'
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
const list = (title: string, rows: Array<{ file: string; reason?: string }>) => {
  if (rows.length) process.stdout.write(`\n${title}:\n${rows.map(row => `  ${row.file}${row.reason ? ` (${row.reason})` : ''}`).join('\n')}\n`)
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === '--help') { process.stdout.write(help); return }
  const apply = args.includes('--aplicar')
  const folders = args.filter(arg => arg !== '--aplicar')
  if (folders.length !== 1 || folders[0]!.startsWith('--') || !validDatabaseUrl(process.env.DATABASE_URL)) { invalid(); return }
  const folder = folders[0]!
  let files: ImportFile[]
  try {
    const names = (await readdir(folder)).filter(name => /\.cho$/i.test(name))
    files = await Promise.all(names.map(async file => ({ file, content: await readFile(join(folder, file), 'utf8') })))
  } catch {
    process.stderr.write('The folder could not be read.\n')
    process.exitCode = 1
    return
  }
  const db = connectDatabase(process.env.DATABASE_URL)
  try {
    const report = await importSongs(db, files, apply)
    process.stdout.write(`${apply ? 'Aplicado' : 'Simulacro (no se escribió nada)'}: ${files.length} archivos .cho\n  creados: ${report.created}\n  completados: ${report.filled}\n  omitidos por ya tener letra: ${report.skipped.length}\n  ambiguos: ${report.ambiguous.length}\n  con problema: ${report.problems.length}\n`)
    list('Omitidos por ya tener letra', report.skipped)
    list('Ambiguos (hay varios cantos sin letra con ese título)', report.ambiguous)
    list('Con problema', report.problems)
    if (!apply) process.stdout.write('\nPara escribir, repite el comando con --aplicar.\n')
  } catch {
    process.stderr.write('Import unavailable.\n')
    process.exitCode = 1
  } finally {
    await db.$disconnect().catch(() => {})
  }
}
// No dotenv loader and no raw exception output: errors may carry connection details.
await main().catch(() => {
  process.stderr.write('Import unavailable.\n')
  process.exitCode = 1
})
