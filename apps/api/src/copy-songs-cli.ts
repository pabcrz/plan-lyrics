import { connectDatabase } from './database.ts'
import { copySongs } from './copy-songs.js'

const help = 'Usage: pnpm --filter @plan-lyrics/api db:copy-songs [--aplicar]\nCopies the General songs (lyrics, sections, key, order and the «Publicable» mark; «Canto nuevo» belongs to each church and is not copied) from the SOURCE_DATABASE_URL database into the DATABASE_URL one.\nSongs the target already has (same title and author) are never touched. Without --aplicar it only simulates: nothing is written.\nSupply both URLs in the environment. No dotenv files are loaded. Only counts and the host of both databases are printed, so you can check the direction before using --aplicar.\nExit codes: 0 success/help, 1 database failure, 2 invalid input/config.\n'
const host = (value: string) => new URL(value).hostname
const valid = (value: string | undefined): value is string => {
  try {
    const url = new URL(value ?? '')
    return ['postgres:', 'postgresql:'].includes(url.protocol) && Boolean(url.hostname && url.pathname.length > 1)
  } catch { return false }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === '--help') { process.stdout.write(help); return }
  const apply = args.includes('--aplicar')
  const from = process.env.SOURCE_DATABASE_URL
  const to = process.env.DATABASE_URL
  if (args.some(arg => arg !== '--aplicar') || !valid(from) || !valid(to) || from === to) {
    process.stderr.write('Invalid input or configuration. Use --help.\n')
    process.exitCode = 2
    return
  }
  process.stdout.write(`Origen:  ${host(from)}\nDestino: ${host(to)}\n`)
  const source = connectDatabase(from)
  const target = connectDatabase(to)
  try {
    const report = await copySongs(source, target, apply)
    process.stdout.write(`${apply ? 'Aplicado' : 'Simulacro (no se escribió nada)'}:\n  cantos creados: ${report.created}\n  cantos que ya estaban (no se tocaron): ${report.skipped}\n  tipos de sección creados: ${report.sectionTypesCreated}\n`)
    if (!apply) process.stdout.write('\nPara escribir, repite el comando con --aplicar.\n')
  } catch {
    process.stderr.write('Copy unavailable.\n')
    process.exitCode = 1
  } finally {
    await Promise.all([source.$disconnect(), target.$disconnect()]).catch(() => {})
  }
}
// No dotenv loader and no raw exception output: errors may carry connection details.
await main().catch(() => {
  process.stderr.write('Copy unavailable.\n')
  process.exitCode = 1
})
