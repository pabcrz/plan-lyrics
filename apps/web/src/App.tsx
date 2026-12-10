import { useState, type ReactNode } from 'react'
import { AppearanceSheet, Button, Icon } from './ui'

const SONGS = [
  { title: 'Salmo 150', author: '', key: 'C' },
  { title: 'El Dios Que Adoramos', author: 'La Ibi', key: 'G' },
  { title: 'Quiero Levantar Mis Manos', author: 'Marcos Witt', key: 'A' },
  { title: 'El Poderoso De Israel', author: '', key: 'Dm' },
]

const initials = 'grid place-items-center rounded-full bg-accent-soft text-[0.8125rem] font-extrabold text-accent-soft-text'

/** Un servicio de muestra, en el mismo orden que la pantalla del servicio. Fecha y personas son ficticias. */
function SampleService() {
  return (
    <figure aria-label="Ejemplo de setlist" className="m-0 w-full max-w-[430px] rotate-2 rounded-lg bg-surface pb-5 text-text shadow-3 transition-[rotate] duration-(--t-base) ease-out hover:rotate-0">
      <div className="grid gap-1 px-6 py-5">
        <p className="m-0 font-display text-[1.75rem] leading-tight font-extrabold">Servicio dominical</p>
        <p className="m-0 flex flex-wrap gap-x-3 text-text-2"><span>Domingo 13 de diciembre</span><span>10:00 a. m.</span></p>
        <div className="mt-3 flex items-center gap-3 leading-snug">
          <span aria-hidden="true" className={`size-10 ${initials}`}>AR</span>
          <span><small className="block text-[0.8125rem] text-text-3">Dirige</small><b className="font-semibold">Ana Ramírez</b></span>
        </div>
      </div>
      <p className="m-0 px-6 pb-1.5 font-display text-lg font-extrabold">Setlist</p>
      <ol className="m-0 list-none p-0 px-3">
        {SONGS.map((song, index) => (
          <li key={song.title} className="grid min-h-[68px] grid-cols-[1.25rem_1fr_3.25rem] items-center gap-3 border-t border-line px-3 py-2 leading-snug">
            <span className="text-sm text-text-3 tabular-nums">{index + 1}</span>
            <span><b className="block font-semibold">{song.title}</b>{song.author && <small className="block text-[0.8125rem] text-text-2">{song.author}</small>}</span>
            <span className="grid h-10 place-items-center rounded-md bg-accent-soft font-display text-xl font-extrabold text-accent-soft-text">{song.key}</span>
          </li>
        ))}
      </ol>
    </figure>
  )
}

/** Página principal: lo que ve quien aún no inició sesión. `authentication` es el botón de entrada (o el aviso de configuración). */
export function App({ authentication }: { authentication?: ReactNode }) {
  const [looking, setLooking] = useState(false)

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip">
      <header className="mx-auto flex min-h-20 w-full max-w-5xl items-center gap-2 px-5">
        <span aria-hidden="true" className="size-14 bg-current mask-[url(/icons/symbol-white.svg)] mask-contain" />
        <span className="flex-1 text-lg font-extrabold tracking-tight">Plan &amp; Lyrics</span>
        <Button variant="quiet" onClick={() => setLooking(true)}><Icon name="palette" />Apariencia</Button>
      </header>
      <AppearanceSheet open={looking} onClose={() => setLooking(false)} />

      <main className="mx-auto grid w-full max-w-5xl flex-1 content-center items-center gap-12 px-5 pt-8 pb-16 md:grid-cols-[1.1fr_1fr]">
        <div className="grid content-start gap-5">
          <div>
            <h1 className="m-0 max-w-[12ch] font-display text-[2.75rem] leading-none font-extrabold text-balance md:text-7xl">¿Qué cantamos este domingo?</h1>
            <svg aria-hidden="true" viewBox="0 0 440 40" preserveAspectRatio="none" className="draw mt-2.5 block h-10 w-full max-w-[420px] fill-none stroke-(--a-500) stroke-[7]">
              <path strokeLinecap="round" d="M6 26C80 8 170 8 240 20s100 14 128-2c18-12-6-24-16-8-9 16 24 24 82 6" />
            </svg>
          </div>
          <p className="m-0 max-w-[34ch] text-lg">Aquí ves quién dirige, qué vamos a cantar y en qué tono.</p>
          <div className="mt-2 grid justify-items-start gap-2">{authentication}</div>
          <p className="m-0 text-sm text-text-2">Entra con el correo con el que te invitaron.</p>
          <div className="mt-3 flex items-center">
            {['AR', 'LM', 'JP', 'SG'].map((name) => <span key={name} aria-hidden="true" className={`-mr-2 size-11 border-3 border-surface ${initials}`}>{name}</span>)}
            <span className="ml-5 font-semibold">El equipo de este domingo</span>
          </div>
        </div>
        <div className="grid justify-items-center md:justify-items-end"><SampleService /></div>
      </main>
    </div>
  )
}
