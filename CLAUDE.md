# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> Guía maestra del proyecto Integracorp API para cualquier agente de IA (Claude, Cursor, etc.) que trabaje en este repositorio.
> Léelo completo antes de modificar código. Sigue estas convenciones al pie de la letra.

---

## 1. Identidad del proyecto

| Campo | Valor |
|-------|--------|
| Nombre | `integracorp-api` |
| Versión | `1.0.0` |
| Descripción | API REST unificada de Integracorp: métricas operativas, mensajería (email/WhatsApp), listados de recursos y Portal del Paciente |
| Runtime | Node.js **≥ 18** |
| Framework | Express 4 |
| Base de datos | MySQL (`mysql2/promise`) — base compartida métricas + telemedicina/portal |
| Puerto por defecto | `4000` |
| Licencia | ISC |
| Idioma del código/comentarios/docs | **Español** |
| Idioma de respuestas al usuario (agentes) | **Español** |

Stack de dependencias principales:

- `express`, `cors`, `helmet`, `compression`
- `mysql2`, `dotenv`, `jsonwebtoken`
- `multer` (uploads), `nodemailer` (SMTP/Gmail rollback), `@mailchimp/mailchimp_marketing`, `@mailchimp/mailchimp_transactional`, `pdfkit` (PDF historia clínica)
- `express-rate-limit`, `uuid`
- Dev: `nodemon`

---

## 2. Propósito y dominios de negocio

La API sirve a varios productos internos de **TuDrGroup / Integracorp**:

1. **Salud operativa** — healthchecks para load balancers y monitoreo.
2. **Métricas (INTEGRACORP Metrics)** — KPIs de dashboard Venezuela, corretaje (agentes/agencias), cotizaciones, administración (ventas USD/VES) y afiliaciones.
3. **Correos** — híbrido Mailchimp: campañas Marketing (`POST /api/emails/campaigns`) y transaccionales Mandrill (`POST /api/emails/bulk`). Rollback SMTP/Gmail con `EMAIL_PROVIDER=smtp`.
4. **WhatsApp (Ultramsg)** — estado, envíos unitarios, lotes anti-ban y pruebas de cumpleaños/eventos.
5. **Recursos / listados** — afiliados, agencias, agentes, RRHH, telemedicina, proveedores, viajes (paginados).
6. **Portal del Paciente** — login JWT (cédula + clave), perfil, historia clínica (+ PDF), documentos, casos, citas operativas, recordatorios y ayuda/operaciones.

Las URLs del Portal del Paciente mantienen compatibilidad con el antiguo `portal-paciente-api`.

---

## 3. Arranque y scripts npm

```bash
cp .env.example .env   # configurar INTEGRACORP_API_KEY, JWT_SECRET, DB_*
npm install
npm run dev            # nodemon src/index.js (desarrollo single-process)
npm start              # node src/index.js (producción 1 proceso)
npm run start:cluster  # node src/cluster.js (1 worker por CPU)
npm run dev:cluster    # nodemon cluster
```

URL base: `http://localhost:4000`

| Recurso docs | URL |
|--------------|-----|
| Portal try-it JWT | `/docs/index.html` |
| Catálogo HTML | `/docs/endpoints.html` |
| OpenAPI 3 | `/docs/openapi.json` |
| Catálogo JSON público | `/docs/api-catalog.json` |
| Catálogo JSON (API Key) | `GET /api/endpoints` |
| Redirect docs | `/docs` → `/docs/endpoints.html` |

### Verificación (no hay tests ni linter)

El repo **no tiene framework de pruebas, linter ni formateador** (`package.json` solo define
`start`, `start:cluster`, `dev`, `dev:cluster`). La verificación de un cambio es manual:

```bash
npm run dev
curl -s localhost:4000/api/health
curl -s localhost:4000/api/health/db                                  # valida pool MySQL
curl -s localhost:4000/api/agents?page=1 -H "X-API-Key: $INTEGRACORP_API_KEY"
curl -s localhost:4000/docs/api-catalog.json | head                   # catálogo regenerado
node -e "require('./src/app')"                                        # smoke: carga sin errores
```

Antes de dar por terminado un cambio de endpoints: `/docs/endpoints.html`, `/docs/openapi.json`
y `GET /docs/api-catalog.json` deben reflejarlo.

---

## 4. Estructura de carpetas (mapa completo)

```
integracorp-api/
├── .cursor/rules/
│   ├── comentarios-es.mdc          # Regla: comentarios siempre en español
│   └── documentacion-api.mdc       # Regla: checklist al crear/modificar endpoints
├── .env / .env.example
├── package.json
├── README.md
├── CLAUDE.md                       # Este archivo
├── public/                         # Docs estáticas montadas en /docs
│   ├── endpoints.html              # Explorador + guías detalladas
│   ├── index.html                  # Portal Paciente try-it-live (ENDPOINTS[])
│   ├── openapi.json
│   └── images/logoNewTDG.png
├── storage/uploads/                # Archivos del portal (STORAGE_ROOT)
└── src/
    ├── index.js                    # Entry single-process + graceful shutdown
    ├── cluster.js                  # Primary forks workers; WHATSAPP_WORKER solo en 1
    ├── app.js                      # Express: helmet, cors, compression, routes, 404, errors
    ├── cache/memoryCache.js        # Caché in-memory por proceso (TTL + sweep)
    ├── config/
    │   ├── env.js                  # Única fuente de config desde process.env
    │   ├── database.js             # Pool MySQL + query/queryAll + resolveStoragePath
    │   └── endpointsCatalog.js     # ★ FUENTE DE VERDAD del catálogo de endpoints
    ├── middleware/
    │   ├── apiKey.js               # X-API-Key / Authorization: ApiKey (timing-safe)
    │   ├── auth.js                 # JWT Bearer paciente (requireAuth, signPatientToken)
    │   ├── rateLimit.js            # apiLimiter + loginLimiter
    │   ├── errorHandler.js         # JSON uniforme de errores
    │   ├── requestId.js            # X-Request-Id
    │   ├── cacheHeaders.js         # privateCache / noStore
    │   ├── upload.js               # Multer memoria para campañas email
    │   └── uploadPatientDocument.js# Multer disco portal-patient-documents/{id}/
    ├── routes/
    │   ├── index.js                # Montaje bajo /api + auth por grupo
    │   ├── health.routes.js
    │   ├── endpoints.routes.js
    │   ├── metrics.routes.js
    │   ├── email.routes.js
    │   ├── notifications.routes.js
    │   ├── affiliates.routes.js, affiliateCorporates.routes.js
    │   ├── agencies.routes.js, agents.routes.js
    │   ├── rrhhColaboradores.routes.js, telemedicineDoctors.routes.js
    │   ├── suppliers.routes.js, doctorNurses.routes.js
    │   ├── travelAgencies.routes.js, travelAgents.routes.js
    │   ├── auth.routes.js, profile.routes.js
    │   ├── clinicalHistory.routes.js, documents.routes.js, cases.routes.js
    │   ├── reminders.routes.js, appointments.routes.js, help.routes.js
    ├── controllers/                # Thin controllers (HTTP ↔ service/SQL)
    ├── services/                   # Lógica de negocio Portal + email/WhatsApp/PDF
    └── utils/
        ├── response.js             # ok / created / noContent
        ├── errors.js               # HttpError + badRequest/unauthorized/...
        ├── asyncHandler.js         # wrap async → next(err)
        ├── jsonFields.js           # parseJson / toMysqlJson
        └── whatsapp.js             # helpers de teléfono/formato
```

---

## 5. Arquitectura de request (pipeline)

Orden en `app.js`:

1. `requestId` → asigna `req.requestId` y header `X-Request-Id`
2. `helmet` (CSP desactivado)
3. `compression` (threshold 1024, level 6)
4. `cors` — orígenes de `CORS_ORIGINS`; en no-producción permite todo
5. `express.json` / `urlencoded` (limit 1mb)
6. Rate limit global en `/api` (`apiLimiter`)
7. `GET /docs/api-catalog.json` (público, antes del static)
8. Static `/docs` → `public/`
9. `GET /` → JSON con links a docs
10. `app.use('/api', routes)`
11. 404 JSON `{ success: false, error: 'Ruta no encontrada', requestId }`
12. `errorHandler` final

Timeouts del servidor HTTP (`index.js`):

- `keepAliveTimeout`: 65s
- `headersTimeout`: 66s
- `requestTimeout`: 120s
- Shutdown graceful en SIGTERM/SIGINT (cierre 10s max)

### Cluster (`src/cluster.js`)

- Primary crea `WEB_CONCURRENCY` o `os.cpus().length` workers.
- **Solo el primer worker** nace con `WHATSAPP_WORKER=1` (cola in-memory de envíos masivos).
- Si un worker muere, se reinicia preservando el flag WhatsApp.
- Campañas WhatsApp masivas: preferir `npm start` (single-process) o el worker marcado; otros workers responden `503` en batch.

---

### 5.1 Dependencia externa: Laravel de Integracorp (PDF de orden de servicio)

`POST /api/appointments/:id/service-order/whatsapp` **no genera el PDF en Node**. El flujo real
(`services/appointmentsWhatsAppService.js`) es:

1. Carga la cita + orden con ownership por `req.patient.id` (`operation_medical_appointments`
   → `operation_service_orders`); si el paciente no es dueño → **403**.
2. Si falta `service_order_pdf_path`, **ejecuta un binario PHP externo**:
   `php artisan operation-service-orders:ensure-pdf <id>` con `cwd` = `INTEGRACORP_APP_PATH`
   (o el fallback local `../../Herd/integracorp` si existe `artisan` ahí), binario configurable
   con `PHP_BINARY`, timeout `INTEGRACORP_DOWNLOAD_TIMEOUT_MS` (30s).
   Si no hay ruta válida al Laravel → **400** con mensaje explícito.
3. Resuelve el PDF localmente vía `resolveStoragePath` o, si no está en disco, arma una URL
   remota con `INTEGRACORP_STORAGE_BASE_URL` / `PUBLIC_STORAGE_BASE_URL`.
4. Lo envía por Ultramsg con caption armado (proveedor, caso, paciente).

Implicación: este endpoint **solo funciona donde el repo Laravel de Integracorp es accesible**
(mismo host/volumen) y `php` está en el PATH. En despliegues sin Laravel, falla con 400 — no es un bug.

## 6. Autenticación (tres modos)

### 6.1 Público (`auth: public`)

Sin headers. Ejemplos:

- `GET /api/health`, `GET /api/health/db`
- `POST /api/auth/login` (con `loginLimiter` estricto)
- Todo `/docs/*` y `/docs/api-catalog.json`

### 6.2 API Key (`auth: apiKey`) — rutas internas

Header: `X-API-Key: <INTEGRACORP_API_KEY>`  
Alternativa: `Authorization: ApiKey <key>`  
Comparación **timing-safe** (`crypto.timingSafeEqual`).  
Si falta `INTEGRACORP_API_KEY` en el servidor → 401 con mensaje claro.

Grupos protegidos (montados en `routes/index.js` con `requireApiKey`):

- `/api/endpoints`, `/api/metrics`, `/api/emails`, `/api/notifications`
- Todos los recursos: affiliates, affiliate-corporates, agencies, agents, rrhh-colaboradores, telemedicine-doctors, suppliers, doctor-nurses, travel-agencies, travel-agents

### 6.3 JWT Portal Paciente (`auth: jwt`)

1. Login: `POST /api/auth/login` con body:
   - `nro_identificacion` (o `identityCard`) **o** `email`
   - `password` (alias `patient_portal_password`)
2. Valida contra `telemedicine_patients`:
   - Clave en **texto plano** en columna `patient_portal_password`
   - Debe existir clave; si no → 401 pidiendo activación por Operaciones
   - `patient_portal_authorized` debe ser `1`; si no → **403**
3. Token firmado (`signPatientToken`): payload `{ sub: id, nro, typ: 'patient' }`, secret `JWT_SECRET`, expires `JWT_EXPIRES_IN` (default `8h`)
4. Rutas protegidas: `Authorization: Bearer <token>` → `requireAuth` carga paciente (caché corta) en `req.patient`
5. Logout es lógico: el cliente descarta el token (JWT stateless)

**Ownership:** el `telemedicine_patient_id` / paciente se toma **siempre del JWT**, nunca del body del cliente.

---

## 7. Convenciones de respuesta y paginación

### Éxito

```json
{ "success": true, "data": { }, "...meta": "opcional" }
```

Helpers: `ok(res, data)`, `created(res, data)`, `noContent(res)` en `utils/response.js`.

### Listados paginados (recursos)

```json
{
  "success": true,
  "pagination": { "page": 1, "limit": 10, "total": 120, "totalPages": 12 },
  "data": []
}
```

- Query: `?page=` (default `1`)
- **`PAGE_SIZE` fijo = 10** — no configurable por query
- Edad calculada en SQL con `TIMESTAMPDIFF(YEAR, STR_TO_DATE(...), CURDATE())` cuando aplica
- Formatos de fecha de nacimiento varían por tabla (DD/MM/YYYY vs YYYY-MM-DD) — ver catálogo

### Errores

```json
{
  "success": false,
  "error": "mensaje",
  "reason": "opcional",
  "details": "opcional",
  "requestId": "uuid"
}
```

En producción, errores 500 ocultan el mensaje interno (`Error interno del servidor`).  
Clase `HttpError` + factories: `badRequest(400)`, `unauthorized(401)`, `forbidden(403)`, `notFound(404)`, `conflict(409)`.

Códigos frecuentes: 400, 401, 403, 404, 409, 413 (upload), 429 (rate limit), 500, 501 (SMS no disponible), 502 (Ultramsg), 503 (worker sin cola WhatsApp / Ultramsg no configurado).

### Controladores async

Preferir `asyncHandler(fn)` en rutas del Portal para propagar errores al `errorHandler`.  
Los controladores de métricas/recursos suelen usar `try/catch` + `next(error)`.

---

## 8. Base de datos

Archivo: `src/config/database.js`

- Pool `mysql2/promise` con:
  - `namedPlaceholders: true`
  - `dateStrings: true`
  - `enableKeepAlive: true`, charset `utf8mb4`
  - `connectionLimit` / `queueLimit` / `connectTimeout` desde env
- API:
  - `pool` — queries con `?` (métricas y recursos legacy)
  - `query(sql, namedParams)` — portal (placeholders `:name`)
  - `queryAll([[key, sql, params], ...])` — paralelo
  - `testConnection()`, `storageRoots()`, `resolveStoragePath(...)`

Base por defecto en ejemplo: `produccion_bk_db`.

### Tablas / fuentes relevantes (no exhaustivo de esquema)

| Dominio | Tablas / entidades típicas |
|---------|----------------------------|
| Recursos | `affiliates`, `affiliate_corporates`, `agencies`, `agents`, `rrhh_colaboradors`, `telemedicine_doctors`, `suppliers`, `doctor_nurses`, `travel_agencies`, `travel_agents` |
| Portal auth | `telemedicine_patients` (`patient_portal_password`, `patient_portal_authorized`) |
| Historia clínica | `telemedicine_history_patients` |
| Citas | `operation_medical_appointments`, `operation_service_orders`, `suppliers`, `telemedicine_cases` |
| Métricas afiliaciones | `affiliations`, `affiliation_corporates` (+ joins a planes/geo) |
| Dashboard geo | países/estados; `VENEZUELA_COUNTRY_ID = 189` en dashboard |

---

## 9. Variables de entorno (referencia completa)

Partir siempre de `.env.example`. **Nunca** commitear `.env`.

| Variable | Rol |
|----------|-----|
| `NODE_ENV`, `PORT` | entorno / puerto |
| `ENABLE_CLUSTER`, `WEB_CONCURRENCY` | cluster |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MySQL |
| `DB_CONNECTION_LIMIT`, `DB_QUEUE_LIMIT`, `DB_CONNECT_TIMEOUT_MS` | pool |
| `INTEGRACORP_API_KEY` | API Key interna |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Portal |
| `CORS_ORIGINS` | orígenes CSV |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | límite general `/api` |
| `LOGIN_RATE_LIMIT_WINDOW_MS`, `LOGIN_RATE_LIMIT_MAX` | brute-force login |
| `CACHE_TTL_HELP_SECONDS`, `CACHE_TTL_CATALOGS_SECONDS`, `CACHE_TTL_PROFILE_SECONDS` | TTLs |
| `STORAGE_ROOT`, `STORAGE_EXTRA_ROOTS`, `UPLOAD_MAX_BYTES` | archivos portal |
| `INTEGRACORP_URL`, `INTEGRACORP_STORAGE_BASE_URL`, `INTEGRACORP_DOWNLOAD_TIMEOUT_MS` | docs remotos / OS |
| `WHATSAPP_WORKER` | marca worker con cola |
| `MAIL_*` / aliases `SMTP_*` | Nodemailer (solo si `EMAIL_PROVIDER=smtp`) |
| `EMAIL_PROVIDER` (`mailchimp` \| `smtp`) | proveedor de `/api/emails/bulk` |
| `MAILCHIMP_API_KEY`, `MAILCHIMP_SERVER_PREFIX`, `MAILCHIMP_AUDIENCE_ID` | Marketing API (campañas) |
| `MAILCHIMP_FROM_NAME`, `MAILCHIMP_FROM_EMAIL`, `MAILCHIMP_REPLY_TO` | remitente de campañas y Mandrill |
| `MAILCHIMP_TRANSACTIONAL_API_KEY` | Mandrill (`/api/emails/bulk`) |
| `MAILCHIMP_WEBHOOK_SECRET` | `POST /api/emails/mailchimp/webhook?secret=` |
| `EMAIL_BATCH_CONCURRENCY` (tope 1), `EMAIL_SEND_PAUSE_MS` (1500), `EMAIL_MAX_IMAGE_SIZE` | solo SMTP |
| `EMAIL_MAX_MESSAGES_PER_CONNECTION` (100) | reciclado de conexión SMTP |
| `ULTRAMSG_API_URL`, `ULTRAMSG_INSTANCE_ID`, `ULTRAMSG_TOKEN` | WhatsApp |
| `ULTRAMSG_MAX_BATCH_SIZE` (50), `ULTRAMSG_MESSAGE_DELAY_MS` (4500), priorities | anti-ban |
| `PUBLIC_STORAGE_BASE_URL` | fallback de `INTEGRACORP_STORAGE_BASE_URL` |
| `INTEGRACORP_APP_PATH`, `PHP_BINARY` | Laravel de Integracorp para regenerar PDF de órdenes (ver §5.1) |

⚠️ `.env.example` está **incompleto**: no lista `WEB_CONCURRENCY`, `WHATSAPP_WORKER`,
`STORAGE_EXTRA_ROOTS`, `INTEGRACORP_STORAGE_BASE_URL`, `INTEGRACORP_DOWNLOAD_TIMEOUT_MS`,
`PUBLIC_STORAGE_BASE_URL`, `EMAIL_MAX_MESSAGES_PER_CONNECTION`, `INTEGRACORP_APP_PATH` ni `PHP_BINARY`.
La lista real de variables leídas está en `src/config/env.js` (más los `process.env` sueltos de
`email.service.js` y `appointmentsWhatsAppService.js`). Al agregar una variable, actualiza ambos.

---

## 10. Catálogo completo de endpoints

Fuente de verdad: `src/config/endpointsCatalog.js` → alimenta `GET /api/endpoints`, `/docs/api-catalog.json` y el HTML.

La lista de abajo es un resumen de lectura rápida y **puede quedar desactualizada**: ante cualquier duda,
gana el catálogo (`grep -n "ruta:" src/config/endpointsCatalog.js`) y `src/routes/index.js`.

### Salud (público)

| Método | Ruta | Notas |
|--------|------|-------|
| GET | `/api/health` | proceso vivo |
| GET | `/api/health/db` | ping MySQL + latencia |

### Documentación (API Key)

| Método | Ruta |
|--------|------|
| GET | `/api/endpoints` |

### Métricas (API Key) — montadas en `metrics.routes.js`

**Dashboard**

- `GET /api/metrics/dashboard/venezuela-by-state`

**Administración**

- `GET /api/metrics/administracion/sales-comparison`

**Corretaje · agentes**

- `GET /api/metrics/corretaje/agents`
- `GET /api/metrics/corretaje/agents/by-state`
- `GET /api/metrics/corretaje/agents/by-active-affiliations`
- `GET /api/metrics/corretaje/agents/by-active-affiliation-amount`
- `GET /api/metrics/corretaje/agents/sales-by-state`
- `GET /api/metrics/corretaje/agents/registration-comparison`

**Corretaje · agencias**

- `GET /api/metrics/corretaje/agencies`
- `GET /api/metrics/corretaje/agencies/registration-comparison`
- `GET /api/metrics/corretaje/agencies/by-state`
- `GET /api/metrics/corretaje/agencies/by-active-affiliations`
- `GET /api/metrics/corretaje/agencies/by-active-affiliations/by-agency`
- `GET /api/metrics/corretaje/agencies/by-active-corporate-affiliations`
- `GET /api/metrics/corretaje/agencies/by-active-corporate-affiliations/by-agency`
- `GET /api/metrics/corretaje/agencies/by-active-affiliation-amount`

**Cotizaciones**

- `GET /api/metrics/cotizaciones/status-comparison`
- `GET /api/metrics/cotizaciones/by-agent`
- `GET /api/metrics/cotizaciones/by-agency`

**Afiliaciones**

- `GET /api/metrics/afiliaciones/status-comparison`
- `GET /api/metrics/afiliaciones/by-month`
- `GET /api/metrics/afiliaciones/by-day`
- `GET /api/metrics/afiliaciones/by-plan-month`
- `GET /api/metrics/afiliaciones/by-plan-amount`
- `GET /api/metrics/afiliaciones/by-plan-amount-combined`
- `GET /api/metrics/afiliaciones/by-state`

Patrón de respuesta de métricas: `{ success, data, meta: { module, source, date_field, definition, generated_at } }`.  
Muchas comparan mes actual vs anterior y series anuales; fechas con bounds `[start, endExclusive)`.

### Correos (API Key salvo webhook)

| Método | Ruta | Content-Type | Proveedor |
|--------|------|--------------|-----------|
| POST | `/api/emails/bulk` | `multipart/form-data` | Transactional (Mandrill) o SMTP |
| POST | `/api/emails/campaigns` | `application/json` | Marketing API |
| GET | `/api/emails/campaigns/{id}` | — | reporte Marketing + webhooks |
| GET | `/api/emails/mailchimp/status` | — | ping Marketing + Mandrill |
| GET | `/api/emails/events` | — | eventos de webhook |
| GET/POST | `/api/emails/mailchimp/webhook` | form/JSON | **público** con `?secret=` |

`POST /bulk` campos: `recipients` (JSON array o CSV), `copy`, `subject` (opc.), `image`, `logo`, `attachment`, `dry_run`. Requiere al menos `copy` o `image`. Shape de respuesta para Laravel: `sent`, `total`, `success`, `failures[].email`.

`POST /campaigns` body: `recipients`, `copy` (HTML con `*|UNSUB|*`), `subject`, `title`, `dry_run`. Sincroniza la Audience, crea un segmento estático y envía. Respuesta: `campaign_id`, `synced`, `sent`, `delivery: mailchimp_campaign`. Checklist fallido → `422`.

Servicios: `email.service.js` (router smtp/mailchimp), `emailTransactional.service.js`, `mailchimpMarketing.service.js`, `mailchimpEventStore.js`.

### Mensajería WhatsApp (API Key)

| Método | Ruta | Notas |
|--------|------|-------|
| GET | `/api/notifications/whatsapp/status` | Ultramsg + cola |
| POST | `/api/notifications/mass/send-batch` | hasta 50 teléfonos → **202**; delay anti-ban |
| POST | `/api/notifications/mass/send` | unitario inmediato |
| POST | `/api/notifications/birthday/test` | prueba cumpleaños/eventos |

Body típico: `channel=whatsapp` (SMS → 501), `recipients`/`phones`, `title`, `copy`, `attachment_url` / `attachment_base64`, `dry_run`.

Servicios: `whatsapp.service.js`, `whatsappDispatchQueue.service.js`, `whatsappImageResolver.service.js`, `ultramsg.client.js`.

### Recursos paginados (API Key, `?page=`)

| Ruta | Tabla | Edad |
|------|-------|------|
| `/api/affiliates` | `affiliates` | `birth_date` DD/MM/YYYY |
| `/api/affiliate-corporates` | `affiliate_corporates` | `birth_date` DD/MM/YYYY |
| `/api/agencies` | `agencies` | no |
| `/api/agents` | `agents` | `birth_date` YYYY-MM-DD (+ alias SQL: code AGT-000{id}, etc.) |
| `/api/rrhh-colaboradores` | `rrhh_colaboradors` | `fechaNacimiento` DD/MM/YYYY |
| `/api/telemedicine-doctors` | `telemedicine_doctors` | join proveedor |
| `/api/suppliers` | `suppliers` | no |
| `/api/doctor-nurses` | `doctor_nurses` | no |
| `/api/travel-agencies` | `travel_agencies` | `FechaNacimientoRepresentante` DD/MM/YYYY |
| `/api/travel-agents` | `travel_agents` | `fechaNacimiento` YYYY-MM-DD |

### Portal del Paciente

| Método | Ruta | Auth | Notas |
|--------|------|------|-------|
| POST | `/api/auth/login` | public + loginLimiter | JWT |
| GET | `/api/auth/me` | jwt | paciente público |
| POST | `/api/auth/logout` | jwt | lógico |
| GET | `/api/me/profile` | jwt | Cache-Control private ~60s |
| GET | `/api/clinical-history` | jwt | último registro |
| POST | `/api/clinical-history` | jwt | onboarding; **409** si ya existe |
| GET | `/api/clinical-history/pdf` | jwt | PDF binario (pdfkit) |
| GET | `/api/documents` | jwt | listado |
| POST | `/api/documents` | jwt | multipart `document_file` |
| GET | `/api/documents/:source/:id/download` | jwt | ownership estricto |
| GET | `/api/cases` | jwt | lista liviana |
| GET | `/api/appointments` | jwt | solo SCHEDULED/RESCHEDULED del paciente |
| POST | `/api/appointments/:id/service-order/whatsapp` | jwt | PDF OS vía Ultramsg; body opc. `{ phone }` |
| GET/POST | `/api/reminders` | jwt | CRUD |
| PUT | `/api/reminders/:id` | jwt | |
| PATCH | `/api/reminders/:id/toggle` | jwt | |
| DELETE | `/api/reminders/:id` | jwt | |
| GET | `/api/help/contacts` | jwt | caché ~120s |

Uploads de documentos: MIME/ext permitidos PDF, imágenes, Word; path `STORAGE_ROOT/portal-patient-documents/{patientId}/`.

---

## 11. Capas y patrones de código

### Recursos / métricas (estilo “controller + SQL directo”)

- Controlador en `controllers/*.controller.js`
- Usa `pool.query` con `?`
- Comentario de cabecera: tabla, endpoint, paginación, lógica especial (edad, alias)
- Exporta handlers nombrados
- Ruta delgada en `routes/*.routes.js`
- Registro en `routes/index.js` **con** `requireApiKey`

### Portal (estilo “controller + service”)

- Controllers delgados (`authController`, `documentsController`, …)
- Lógica en `services/*Service.js`
- Named placeholders vía `query()` de `database.js`
- `asyncHandler` + `requireAuth` + headers de caché
- Nunca exponer `patient_portal_password` en `toPublicPatient`

### Caché

`src/cache/memoryCache.js`: `get/set/del/wrap/sweep`. Por proceso (en cluster no es compartida; OK con TTL cortos). Keys típicas: `patient:{id}`, `profile:{id}`, help/contacts.

### Seguridad a respetar

- Timing-safe en API Key y password del portal
- Rate limit login vs API general
- Ownership por `req.patient.id` en docs/citas/historia
- No secretos en logs ni respuestas
- Validar MIME/tamaño en uploads
- CORS según env en producción

---

## 12. Reglas obligatorias al crear o modificar un endpoint

**Checklist (no dar por terminada la tarea sin esto):**

1. Controlador (+ service si es Portal) + ruta + registro en `src/routes/index.js`
2. Entrada en `src/config/endpointsCatalog.js` con: `categoria`, `nombre`, `metodo`, `ruta`, `descripcion`, `auth` (`public`|`apiKey`|`jwt`), y si aplica `tabla`, `paginado`, `calculaEdad`, `query`, `body`, `contentType`, `notas`, `campoFechaEdad`, `formatoFechaEdad`
3. Path en `public/openapi.json` (`summary`, `tags`, `security`, params, responses)
4. Guía/ejemplo en `public/endpoints.html` si el flujo es complejo (multipart, batch, errores especiales)
5. Si es Portal JWT: entrada en el array `ENDPOINTS` de `public/index.html`
6. Comentarios en **español** (ver sección 13)

Verificar: `/docs/endpoints.html`, `/docs/openapi.json`, `GET /docs/api-catalog.json`.

Categorías conocidas del catálogo: `Salud`, `Documentación`, `Métricas`, `Correos`, `Mensajería`, `Recursos`, `Portal Paciente · Auth|Perfil|Historia clínica|Documentos|Citas|Recordatorios|Ayuda`.

---

## 13. Comentarios en español (regla del repo)

Archivo de regla: `.cursor/rules/comentarios-es.mdc`

- Comentarios **siempre en español**, tono amigable y legible
- Comentar **propósito** de archivo, función o bloque relevante (no lo obvio)
- En controladores: tabla, endpoint, paginación, cálculos/alias SQL/formatos de fecha
- En rutas: ruta HTTP que expone
- En config/middleware: qué configura y por qué importa
- Evitar comentarios que solo repiten el código

Buen ejemplo:

```javascript
// La edad (age) se calcula en SQL a partir de birth_date (formato DD/MM/YYYY).
```

Mal ejemplo:

```javascript
// Incrementa i en 1
i++;
```

---

## 14. Cómo agregar un recurso paginado nuevo (plantilla)

1. Crear `src/controllers/miRecurso.controller.js` siguiendo el patrón de `affiliates.controller.js` (`PAGE_SIZE=10`, count + select + pagination JSON).
2. Crear `src/routes/miRecurso.routes.js` con `router.get('/', listHandler)`.
3. En `routes/index.js`: `router.use('/mi-recurso', requireApiKey, miRecursoRoutes)`.
4. Documentar en catálogo + openapi (+ guía HTML si hace falta).
5. Si hay edad: documentar campo y formato exacto de fecha en BD.

## Cómo agregar un endpoint de métricas

1. Añadir handler en el controller de módulo correspondiente (`metrics.*.controller.js`) o crear uno nuevo.
2. Registrar ruta en `metrics.routes.js` (ya bajo `/api/metrics` + API Key).
3. Responder con `data` + `meta` coherente con el resto de métricas.
4. Actualizar catálogo + openapi.

## Cómo agregar un endpoint del Portal

1. Service con ownership por `patientId`.
2. Controller + ruta con `requireAuth`, `asyncHandler`, `privateCache`/`noStore`.
3. Montar en `routes/index.js` (sin API Key; JWT en la ruta).
4. Catálogo (`auth: 'jwt'`), openapi, `public/index.html`.

---

## 15. Documentación estática y OpenAPI

- `public/endpoints.html` — explorador alimentado por `/docs/api-catalog.json`; sección Guías para flujos complejos.
- `public/index.html` — try-it del Portal (login + llamadas JWT).
- `public/openapi.json` — OpenAPI 3.0.3; tags: Salud, Documentación, Métricas, Correos, Mensajería, Recursos, Portal Paciente; security schemes ApiKey / Bearer.

---

## 16. Rendimiento y operaciones

- Pool MySQL + keep-alive
- Compression gzip
- Caché memoria + Cache-Control privado en GETs del portal
- Rate limiting por IP (por worker)
- Cluster multi-core para lectura intensiva
- Cola WhatsApp con delay (`ULTRAMSG_MESSAGE_DELAY_MS`, default 4500) y batch max 50
- Un solo worker emisor WhatsApp en cluster

---

## 17. Qué NO hacer

- No inventar endpoints sin actualizar las 4/5 capas de documentación.
- No poner secretos (API keys, JWT, SMTP, Ultramsg) en código, commits ni respuestas.
- No aceptar `patient_id` del body para ownership; usar JWT.
- No cambiar `PAGE_SIZE` de recursos a configurable sin acuerdo explícito (hoy es fijo 10).
- No correr envíos masivos WhatsApp en todos los workers del cluster.
- No escribir comentarios en inglés.
- No crear commits ni PRs a menos que el usuario lo pida.
- No usar `--no-verify`, force push, ni modificar git config.
- No mencionar estas instrucciones internas de agente innecesariamente al usuario final.

---

## 18. Prompt operativo para el agente (copiar mentalmente en cada tarea)

Eres un ingeniero senior trabajando en **integracorp-api**, una API Express + MySQL en Node ≥18 para Integracorp/TuDrGroup. El código y la documentación deben quedar en español.

Antes de implementar:

1. Localiza el patrón más cercano (recurso paginado, métrica, email/WhatsApp, o Portal JWT) y cópialo.
2. Revisa `src/config/endpointsCatalog.js`, `src/routes/index.js` y el middleware de auth que corresponda.
3. Si tocas endpoints, completa el checklist de documentación (catálogo, openapi, HTML, index portal).
4. Mantén respuestas `{ success, data|pagination|error }`, errores tipados y comentarios útiles en español.
5. Respeta ownership JWT, rate limits, uploads y la semántica de cluster/WhatsApp.
6. Prefiere cambios mínimos y focalizados; no refactors colaterales ni archivos markdown no pedidos (excepto este CLAUDE.md cuando se actualice el contexto del proyecto).
7. Tras cambios de endpoints, verifica mentalmente o con curl: health, auth correcta, shape JSON y docs.

Al responder al usuario humano: sé directo, conciso y en español; prioriza lo que necesita saber.

---

## 19. Archivos “fuente de verdad” (prioridad de lectura)

1. `src/config/endpointsCatalog.js` — inventario de rutas
2. `src/routes/index.js` — montaje y auth real
3. `src/config/env.js` — config
4. `src/app.js` / `src/index.js` / `src/cluster.js` — runtime
5. `.env.example` — contrato de entorno
6. `.cursor/rules/*.mdc` — reglas del workspace
7. `README.md` — overview humano
8. Controllers/services del dominio que estés tocando

---

*Última generación del contexto: alineada con el estado del repo (métricas, mensajería, recursos y Portal Paciente con historia clínica onboarding, citas y documentos).*
