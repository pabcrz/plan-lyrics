# Despliegue en Vercel, Neon y Clerk

Guía para publicar y operar la aplicación: **un solo proyecto de Vercel** que sirve la web y la API desde el mismo dominio, base PostgreSQL en **Neon** e identidad en **Clerk**. Decisión de la persona usuaria; reemplaza el candidato Cloudflare Pages de la [propuesta técnica](propuesta-tecnica.md#plataformas-piloto-y-operación-habitual).

> **Estado:** la beta está desplegada y funcionando con usuarios reales. Lo que sigue sin comprobarse está en [Riesgos y pendientes](#riesgos-y-pendientes).

No pegues valores secretos en el chat, en issues, en commits ni en archivos versionados.

## Entornos

| | Producción | Pruebas |
| --- | --- | --- |
| Rama de Git | `main` | `develop` |
| Entorno de Vercel | Production | Preview |
| Dominio | `https://www.tu-dominio.com` | `https://dev.tu-dominio.com` (dominio de Preview asignado a la rama `develop`) |
| Base de datos | Proyecto de Neon **de producción** | Proyecto de Neon **de pruebas** |
| Clerk | Instancia de **producción** (`pk_live_`, `sk_live_`) | Instancia de **desarrollo** (`pk_test_`, `sk_test_`) |
| Variables | Se cargan solo en *Production* | Se cargan en *Preview* |

Reglas:

- Las claves y la base de un entorno no se reutilizan en el otro. Cada instancia de Clerk tiene su propia clave pública, su propio *issuer* y su propio secreto.
- Los despliegues de Preview de otras ramas o de PR tienen una URL distinta cada vez. La API compara el origen de la sesión de forma exacta, así que en ellos no se puede iniciar sesión: úsalos para ver pantallas, y para probar el flujo completo fusiona en `develop` y abre el dominio de pruebas.
- Para no confundirlos, fuera del dominio de producción la web se marca como desarrollo: etiqueta «Desarrollo», pestaña «DEV», ícono gris y nombre instalado «P&L Dev» (`apps/web/src/dev-mark.ts`; si cambia el dominio de producción, actualízalo ahí). Una aplicación ya instalada conserva su ícono hasta reinstalarla.
- `main` solo recibe PR de release desde `develop` (ver [Publicar una versión](#6-publicar-una-versión)).

## Qué hay en el repositorio

| Archivo | Para qué |
| --- | --- |
| `vercel.json` (raíz) | **Es el que usa el despliegue.** Define dos servicios en un mismo proyecto: `api` (raíz `apps/api`, entrada `src/vercel.ts`) y `web` (raíz `apps/web`, Vite, con rewrite a `index.html` para rutas profundas). Las rutas `/api/(.*)` van al servicio `api` y el resto a `web`; también define las cabeceras de la vista pública `/m/:token`. |
| `apps/api/src/vercel.ts` | Entrada de la API en Vercel: adapta `app.fetch` de Hono. `pnpm dev` y `pnpm start` siguen sirviendo la misma app como servidor Node. |
| `apps/api/src/runtime.ts` | Lee las variables de entorno y construye la app. |
| `apps/api/env.example`, `apps/web/env.example` | Nombres de variables, sin valores. Los archivos `.env` y `.env.*` están ignorados por Git. |
| `apps/api/vercel.json`, `apps/web/vercel.json` | De un esquema anterior de dos proyectos. El despliegue actual no los usa (se comprobó en producción: las cabeceras que solo existen en `apps/web/vercel.json` no se aplican). No los edites esperando efecto en el despliegue. |

### Comportamiento relevante

- **Mismo origen.** La web y la API comparten dominio, así que `VITE_API_URL` va **vacía** (no la crees en Vercel). En local también va vacía: Vite reenvía `/api` al servidor Hono.
- **CORS.** La API responde CORS solo a los orígenes de `WEB_ORIGIN` (exactos, separados por comas; sin comodín, ruta ni `http` fuera de loopback). Sin `WEB_ORIGIN` no envía cabeceras CORS.
- **Sesión.** La API verifica el token de Clerk con tres valores: la clave pública (`CLERK_JWT_KEY`), el *issuer* (`CLERK_ISSUER`) y el origen autorizado (`CLERK_AUTHORIZED_PARTY`). Cualquier diferencia da `401` sin más detalle, a propósito. Si falta alguno o el origen no tiene formato válido, responde `503`.
- **Vista pública** (`/m/:token` en la web, `/api/public/*` en la API). Se sirve con `X-Robots-Tag: noindex, nofollow, noarchive`, `Referrer-Policy: no-referrer` y `Cache-Control: no-store`.
- **Límite de tasa de la vista pública.** Con `VERCEL=1` (lo define la plataforma) la IP del cliente sale de las cabeceras de Vercel; fuera de Vercel esas cabeceras se ignoran. El contador vive en memoria de cada instancia: es una protección parcial, no un límite global exacto.
- **Migraciones.** `prisma.config.ts` usa `DIRECT_URL` si existe y, si no, `DATABASE_URL`. La app en ejecución solo usa `DATABASE_URL`. Las migraciones **nunca se ejecutan en el build ni al arrancar**.
- **Variables y redespliegue.** Vercel aplica las variables solo a despliegues nuevos. Tras cambiar cualquiera, redespliega. Las `VITE_*` se incrustan al compilar la web: al redesplegar desmarca la caché de compilación.

## 1. Neon

Crea **un proyecto de Neon por entorno**, en la región más cercana a la de las funciones de Vercel. En cada proyecto, *Connect* muestra dos cadenas de la misma base:

| Variable | Cadena de Neon | Dónde se usa |
| --- | --- | --- |
| `DATABASE_URL` | **Agrupada** (*Connection pooling* activado): el host contiene `-pooler`. | Vercel, tiempo de ejecución. |
| `DIRECT_URL` | **Directa** (sin `-pooler`). | Solo en tu terminal: migraciones, alta del superadmin y respaldos. **No la cargues en Vercel.** |

Ambas deben incluir `sslmode=require`. `pnpm db:migrate:deploy` rechaza un `DIRECT_URL` que parezca agrupado (`-pooler`, puertos 6432/6543, `pgbouncer`).

## 2. Clerk

Haz esto en cada instancia (desarrollo y producción; son independientes).

1. **Modo solo invitación:** *User & authentication → Access mode → Invite-only*. Comprueba en una ventana privada que ya no ofrece registrarse. Ver [identidad en API](autenticacion-api.md#contrato-y-límites).
2. **Producción:** una instancia de producción exige un dominio propio. Créala con tu dominio y agrega en el DNS los registros CNAME que Clerk indique (`clerk`, `accounts`, `clkmail` y los de DKIM); espera a que Clerk los marque como verificados. No sirve sobre `*.vercel.app`.
3. **Claves** (*API keys*), de la instancia correspondiente:
   - **Publishable key** (`pk_…`) → `VITE_CLERK_PUBLISHABLE_KEY` (va al navegador).
   - **Secret key** (`sk_…`) → `CLERK_SECRET_KEY` (solo servidor).
   - **Clave pública JWT** (*Show JWT public key*) → `CLERK_JWT_KEY`. Pégala **sin comillas**, empezando en `-----BEGIN PUBLIC KEY-----`, con sus saltos de línea y terminando en `-----END PUBLIC KEY-----`. Las comillas del `env.example` son solo para archivos `.env`: en Vercel pasarían a formar parte del valor y la API rechazaría todas las sesiones.
   - ***Issuer*** → `CLERK_ISSUER`: la **Frontend API URL** de la instancia, con `https://` y sin barra final (en producción, `https://clerk.tu-dominio.com`; en desarrollo, `https://<nombre>.clerk.accounts.dev`). Para confirmarlo, abre `<Frontend API URL>/.well-known/openid-configuration`: el campo `issuer` es el valor exacto.
4. **Origen autorizado** → `CLERK_AUTHORIZED_PARTY`: el origen exacto desde el que se abre la web, sin barra final. Admite varios separados por comas.

## 3. Vercel

Un solo proyecto, con el repositorio importado y la configuración tomada del `vercel.json` de la raíz.

**Ramas y dominios** (*Settings*):

- *Environments → Production → Branch Tracking*: `main`.
- *Domains*: el dominio principal conectado a **Production**; si Vercel redirige el dominio raíz a `www` (o al revés), la sesión se origina en el dominio al que llega la persona, así que en producción declara **ambos** orígenes en `CLERK_AUTHORIZED_PARTY` y `WEB_ORIGIN`, con el canónico primero. El subdominio de pruebas conectado a **Preview** y a la rama `develop`. Una misma rama no puede ser a la vez la de producción y la de un dominio de Preview.
- *Deployment Protection*: la protección de Vercel redirige las peticiones de los despliegues de Preview a un inicio de sesión de Vercel, lo que bloquea la API del dominio de pruebas (CORS contra `vercel.com/sso-api`). Para que el dominio de pruebas funcione, desactiva *Vercel Authentication* para Preview. Esto deja accesibles sin cuenta de Vercel todas las URL de Preview; el acceso a la aplicación sigue protegido por Clerk en modo solo invitación, así que mantén la base de pruebas libre de datos reales. En el plan Hobby no hay alternativas intermedias. El dominio de producción debe quedar siempre público (la vista pública se abre sin cuenta).

**Variables de entorno** (*Settings → Environment Variables*). Una variable no puede repetirse en entornos que se solapan: crea una entrada para *Production* y otra para *Preview*, cada una con una sola casilla marcada. No uses *Development*.

| Variable | Production | Preview |
| --- | --- | --- |
| `DATABASE_URL` | Cadena agrupada de la base de producción | Cadena agrupada de la base de pruebas |
| `CLERK_SECRET_KEY` | `sk_live_…` | `sk_test_…` |
| `CLERK_JWT_KEY` | PEM de la instancia de producción | PEM de la instancia de desarrollo |
| `CLERK_ISSUER` | `https://clerk.tu-dominio.com` | `https://<nombre>.clerk.accounts.dev` |
| `CLERK_AUTHORIZED_PARTY` | `https://www.tu-dominio.com,https://tu-dominio.com` | `https://dev.tu-dominio.com` |
| `WEB_ORIGIN` | Igual que `CLERK_AUTHORIZED_PARTY` | `https://dev.tu-dominio.com` |
| `SHARE_LINK_SECRET` | Uno propio de producción | Uno distinto |
| `VITE_CLERK_PUBLISHABLE_KEY` | `pk_live_…` | `pk_test_…` |
| `VAPID_PUBLIC_KEY` | Llave pública propia | Otra |
| `VAPID_PRIVATE_KEY` | Su llave privada | La de esa pareja |
| `VAPID_SUBJECT` | `https://www.tu-dominio.com` | `https://dev.tu-dominio.com` |

`VITE_API_URL` y `DIRECT_URL` no se crean en Vercel. Marca como *Sensitive* las claves secretas (`CLERK_SECRET_KEY`, `SHARE_LINK_SECRET`, `VAPID_PRIVATE_KEY`).

**`SHARE_LINK_SECRET`** (mínimo 32 caracteres). No lo entrega ningún servicio: lo generas tú, una vez por entorno, y solo existe en las variables de Vercel. Con la API se firman los enlaces del ministerio.

```bash
openssl rand -base64 48
```

Pega el resultado en Vercel y guárdalo también en tu gestor de contraseñas **en ese momento**: una variable *Sensitive* ya no se puede leer después. Si lo cambias (o lo pierdes y generas otro), los enlaces que ya compartiste **siguen funcionando**: la vista pública busca el enlace por la huella del token que viene en la dirección y no usa el secreto. Lo que cambia es que la aplicación ya no puede mostrar ni volver a copiar los enlaces antiguos (reconstruiría una dirección distinta, que no existe); para compartir de nuevo uno de ellos, crea un enlace nuevo. Cambiarlo no invalida los enlaces vigentes: si necesitas anularlos, revócalos desde la aplicación. Cámbialo solo ante una filtración, porque quien tenga el secreto y una copia de la base de datos podría reconstruir los enlaces. Sin él, o con menos de 32 caracteres, la API arranca pero no permite crear enlaces y lo avisa en los registros.

**Llaves VAPID** (avisos push). Se generan una vez por entorno:

```bash
pnpm --filter @plan-lyrics/api exec web-push generate-vapid-keys
```

Guárdalas en tu gestor de contraseñas. Si las cambias, cada persona tiene que volver a activar los avisos. Sin las tres variables la aplicación funciona, pero no ofrece activar avisos y al publicar lista a todos como sin avisar.

## 4. Aplicar las migraciones (desde tu terminal)

No hay migración automática. Cada base se migra por separado y **antes de desplegar el código que necesita el cambio**. Con el repositorio instalado (`pnpm install --frozen-lockfile`) y **en la rama que quieras desplegar actualizada** (una copia desactualizada aplica menos migraciones de las debidas), sin escribir la cadena en el historial:

```bash
IFS= read -r -s -p 'DIRECT_URL de Neon (sin pooler): ' DIRECT_URL; printf '\n'
export DIRECT_URL
pnpm db:migrate:deploy
unset DIRECT_URL
```

El script exige `DIRECT_URL`, rechaza cadenas agrupadas, descarta `DATABASE_URL` del entorno del proceso y ejecuta solo `prisma migrate deploy`: aplica las migraciones pendientes y repetirlo es seguro. No hay forma de ejecutar `migrate dev` ni `reset` con este comando. Antes de correrlo, confirma que la cadena es la del proyecto de Neon que quieres migrar.

Para comprobar que el esquema coincide con el repositorio: `pnpm --filter @plan-lyrics/api db:drift` (con `DIRECT_URL` exportada; código 0 si coincide).

## 5. Alta del superadministrador

Solo en una base nueva. Necesitas el **ID de usuario de Clerk** (`user_…`) de tu cuenta, en la instancia de ese entorno. En modo solo invitación, primero invítate desde el panel de Clerk y acepta la invitación; el ID está en *Users →* tu usuario. El comando solo registra el sujeto en la base: no verifica la identidad ni envía invitaciones.

```bash
IFS= read -r -s -p 'Sujeto Clerk del superadmin (user_...): ' owner_subject; printf '\n'
printf '%s' "$owner_subject" | DATABASE_URL="<cadena de Neon del entorno>" pnpm --filter @plan-lyrics/api db:bootstrap-owner
unset owner_subject
```

Salidas: `Initial owner created.` (éxito) y los códigos de [persistencia local](persistencia-local.md#propietario-inicial-operación-local-explícita) (3 si ya existe un propietario). Después de crearlo, entra a la aplicación, crea las iglesias e invita a las demás personas desde la propia aplicación.

## 6. Publicar una versión

1. Fusiona el trabajo en `develop` y compruébalo en el dominio de pruebas.
2. Si hay migraciones nuevas, haz un [respaldo](#8-respaldos) y aplícalas a la base de **producción** ([paso 4](#4-aplicar-las-migraciones-desde-tu-terminal)), desde `develop` actualizado, **antes** de fusionar. Fusiona enseguida. Si fusionas primero, producción despliega código que consulta tablas o columnas que aún no existen.
3. Revisa que las variables de *Production* estén al día.
4. Abre un PR `develop` → `main` y fusiónalo con *merge commit*, no con *squash*. La fusión despliega producción de inmediato.
5. Comprueba la [verificación](#7-verificación-posterior).
6. Devuelve el *merge commit* a `develop` con un PR `main` → `develop`, para que el siguiente release no arrastre esa diferencia.
7. Avisa al equipo que cierre y vuelva a abrir la aplicación: quien la dejó abierta sigue con la versión anterior, que puede mostrar un borrador como «Setlist sin preparar» o fallar al guardar por segunda vez un canto de General.

**Si algo falla después de publicar, corrige hacia adelante.** No uses *Instant Rollback* a una versión anterior a las versiones de cantos por iglesia: ese código no filtra por iglesia y mostraría a todas las versiones y los cantos propios de cada una.

**Acceso al rol.** Desde que el inicio muestra el rol, quien tiene marcado que toca o dirige lee todos los servicios, también en borrador. Antes de publicar esa versión, revisa esas marcas en **Personas** y entra al dominio de pruebas con una cuenta de integrante.

## 7. Verificación posterior

Sustituye `WEB` por el origen que usa la gente (`https://www.tu-dominio.com`). Ninguna de estas comprobaciones requiere secretos.

| Comprobación | Comando | Esperado |
| --- | --- | --- |
| API viva | `curl -s WEB/api/health` | `{"status":"ok","service":"plan-lyrics-api"}` |
| Ruta protegida sin sesión | `curl -s -o /dev/null -w '%{http_code}\n' WEB/api/me/churches` | `401` (un `503` indica una variable de Clerk ausente o inválida) |
| Enlace público inexistente | `curl -s -o /dev/null -w '%{http_code}\n' WEB/api/public/links/mal` | `404` |
| Cabeceras de la vista pública | `curl -sI WEB/m/cualquier-cosa` | `200`, `x-robots-tag: noindex, nofollow, noarchive`, `referrer-policy: no-referrer`, `cache-control: no-store` |
| CORS | `curl -si -H 'Origin: WEB' WEB/api/health` | incluye `access-control-allow-origin: WEB`; con otro origen, no lo incluye |

Después, a mano:

1. Abre `WEB`, inicia sesión con el superadmin y comprueba que ves tus iglesias y datos.
2. Crea un enlace del ministerio y ábrelo en una ventana privada (comprueba `SHARE_LINK_SECRET`).
3. Invita desde **Cuentas** a un correo de prueba tuyo: debe llegar el correo, completarse el alta en modo solo invitación y aparecer el usuario local. Si falla, el plan B está en [accesos](accesos.md#pendientes-y-no-verificado).

## 8. Respaldos

El plan gratuito de Neon solo permite restaurar hasta 6 horas atrás. Mientras no pagues un plan con más historial, haz un respaldo propio de la base de producción cada semana y antes de cualquier migración.

Necesitas `pg_dump` en una versión **igual o mayor** que la de la base (Neon usa PostgreSQL 18; en macOS, `brew install postgresql@18`). Con la cadena **directa**:

```bash
IFS= read -r -s -p 'DIRECT_URL de producción: ' DIRECT_URL; printf '\n'
pg_dump "$DIRECT_URL" --format=custom --no-owner --file="plan-lyrics-$(date +%F).dump"
unset DIRECT_URL
```

- El archivo contiene datos reales de personas: guárdalo **fuera del repositorio**, en un lugar privado, y nunca lo subas a Git.
- Un respaldo que no se ha probado no es un respaldo. Restáuralo al menos una vez en una base vacía y desechable (por ejemplo, un proyecto de Neon temporal): `pg_restore --no-owner -d "<cadena de la base vacía>" plan-lyrics-AAAA-MM-DD.dump`.

## 9. Copiar los cantos de otro entorno (opcional)

Sirve para llenar un entorno con los cantos de otro (por ejemplo, producción con los de pruebas) sin arrastrar servicios, setlists ni personas. Copia **todos los cantos de General** del origen, incluidos los de prueba: revisa antes esa biblioteca. Los cantos y las versiones propias de cada iglesia son privados y no se copian.

1. **Respaldo** de la base de destino ([paso 8](#8-respaldos)) antes de escribir.
2. **Simulacro.** No escribe nada. El destino es `DATABASE_URL`:

   ```bash
   IFS= read -r -s -p 'Cadena del origen: ' SOURCE_DATABASE_URL; printf '\n'
   IFS= read -r -s -p 'Cadena del destino: ' DATABASE_URL; printf '\n'
   export SOURCE_DATABASE_URL DATABASE_URL
   pnpm --filter @plan-lyrics/api db:copy-songs
   ```

   Comprueba que el `Origen` y el `Destino` que imprime son los que esperas (si están al revés, copiaría en sentido contrario) y que los conteos tienen sentido.
3. **Aplicar.** Repite el mismo comando con `--aplicar` y, al terminar, `unset SOURCE_DATABASE_URL DATABASE_URL`.

Crea solo los cantos que General no tiene en el destino (mismo título y autor); los que ya existen no se tocan. Copia la letra con sus secciones, el tono, el orden y la marca «Publicable» (la marca «Canto nuevo» es de cada iglesia y no se copia), y crea los tipos de sección que falten. No imprime letras. No es transaccional: si se interrumpe, repite el comando; retoma lo que falte sin duplicar.

## Problemas frecuentes

| Síntoma | Causa probable |
| --- | --- |
| `401` en todas las rutas con sesión iniciada | `CLERK_JWT_KEY` de otra instancia, truncada o con comillas; `CLERK_ISSUER` con barra final o de otra instancia; o `CLERK_AUTHORIZED_PARTY` distinto del origen real (por ejemplo, falta la variante con `www`). Para ver qué trae la sesión, en la consola del navegador con la sesión iniciada: `const t = await window.Clerk.session.getToken(); const p = JSON.parse(atob(t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))); ({ iss: p.iss, azp: p.azp })`. `iss` y `azp` deben ser exactamente `CLERK_ISSUER` y uno de los de `CLERK_AUTHORIZED_PARTY`. Nunca compartas el token en sí. |
| «No se pudo cargar nada» en el dominio de pruebas, con errores de CORS contra `vercel.com/sso-api` | *Vercel Authentication* activa en Preview ([paso 3](#3-vercel)). |
| Cambié una variable y no hizo efecto | Falta redesplegar. |
| `503` puntual en el primer acceso tras un rato sin uso | Neon reactiva el cómputo tras suspenderlo (la API espera 3 s al conectar). Reintentar funciona. |
| Pantallas con error tras publicar | Faltan migraciones en la base de producción ([paso 6](#6-publicar-una-versión), punto 2). |

## Riesgos y pendientes

- **Invitación real de Clerk.** El envío de invitaciones desde **Cuentas** a personas reales se debe comprobar de punta a punta en cada entorno antes de abrir la beta a más gente.
- **Cabeceras de privacidad de `/p/:token`, `/cantos` y `/cancionero`.** Ya están en el `vercel.json` de la raíz y se comprobaron en el dominio de pruebas. Producción las recibe con el siguiente release de `develop` a `main`; después de publicarlo, comprueba con `curl -sI WEB/p/x` (y las otras dos rutas) que aparecen `x-robots-tag` y `referrer-policy`, y elimina este punto.
- **Neon.** El plan gratuito suspende el cómputo por inactividad y limita almacenamiento y horas de cómputo. Revisa las cuotas antes de crecer. Una migración destructiva se aplica sin copia previa: haz un [respaldo](#8-respaldos) antes.
- **Límite de tasa parcial.** Es por instancia; varias instancias o rotación de IPv6 lo diluyen. Un límite global exigiría un almacén compartido (decisión aparte).
- **Clerk.** Una `CLERK_JWT_KEY` rotada en Clerk debe actualizarse en Vercel y requiere redesplegar.
- **Sin SLA.** Los planes de Vercel, Neon y Clerk pueden cambiar de cuotas y condiciones; no se prometen garantías de disponibilidad.
