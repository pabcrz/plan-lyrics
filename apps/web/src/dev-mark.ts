/** Dev y producción comparten identidad: fuera del dominio de producción la app se marca como desarrollo. */
const PRODUCTION = ['www.plan-lyrics.online', 'plan-lyrics.online']

export function markDevelopment(hostname = window.location.hostname) {
  if (PRODUCTION.includes(hostname)) return
  const set = (selector: string, name: string, value: string) => document.querySelector(selector)?.setAttribute(name, value)
  document.title = 'DEV · Plan & Lyrics'
  set('link[rel="icon"]', 'href', '/icons/dev-icon.svg')
  // El ícono y el nombre con que queda instalada en el celular.
  set('link[rel="apple-touch-icon"]', 'href', '/icons/dev-apple-touch-icon.png')
  set('link[rel="manifest"]', 'href', '/dev.webmanifest')
  set('meta[name="apple-mobile-web-app-title"]', 'content', 'P&L Dev')
  const badge = document.createElement('div')
  badge.textContent = 'Desarrollo'
  badge.className = 'print:hidden'
  // No intercepta toques: lo que quede debajo se sigue pudiendo usar.
  badge.style.cssText = 'position:fixed;top:env(safe-area-inset-top,0px);left:50%;transform:translateX(-50%);z-index:100;pointer-events:none;background:#6B7280;color:#fff;font:600 10px/1 system-ui,sans-serif;padding:3px 10px;border-radius:0 0 8px 8px'
  document.body.append(badge)
}
