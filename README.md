# Integracorp API

API REST en Node.js, Express y MySQL para Integracorp.

- Expone salud del servicio, métricas operativas, listados y campañas de correo o WhatsApp.
- Protege las rutas internas con API Key.
- Incluye el Portal del Paciente con login por cédula + clave (`patient_portal_password`) y JWT.

## Requisitos y arranque

- Node.js 18 o superior.
- MySQL con las tablas de métricas, telemedicina y Portal del Paciente.

```bash
cp .env.example .env
# Configure INTEGRACORP_API_KEY, JWT_SECRET y DB_* antes de arrancar.
npm install
npm run dev
```

Otros modos:

```bash
npm start              # Producción en un proceso
npm run start:cluster  # Producción usando todos los núcleos
```

La API queda disponible en `http://localhost:4000`.

## Documentación

| Recurso | URL |
|---------|-----|
| Portal del Paciente (try-it JWT) | `http://localhost:4000/docs/index.html` |
| Documentación completa (HTML) | `http://localhost:4000/docs/endpoints.html` |
| OpenAPI 3 | `http://localhost:4000/docs/openapi.json` |
| Catálogo JSON público | `http://localhost:4000/docs/api-catalog.json` |
| Catálogo JSON (API Key) | `GET /api/endpoints` |

La fuente de verdad del listado de rutas es `src/config/endpointsCatalog.js`.

## Autenticación

| Tipo | Rutas | Ejemplo |
|---|---|---|
| Público | Salud y login | `curl -s http://localhost:4000/api/health` |
| API Key | Métricas, correos, WhatsApp, recursos y catálogo | `curl -s http://localhost:4000/api/metrics/dashboard/venezuela-by-state -H "X-API-Key: $INTEGRACORP_API_KEY"` |
| JWT | Funciones del Portal del Paciente | `curl -s http://localhost:4000/api/me/profile -H "Authorization: Bearer $TOKEN"` |

Obtenga el token del Portal del Paciente:

```bash
curl -s -X POST http://localhost:4000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"nro_identificacion":"V-12345678","password":"clave-del-portal"}'
```

La clave se valida contra `telemedicine_patients.patient_portal_password` (texto plano). También se acepta el alias `patient_portal_password` en el body. Además, `patient_portal_authorized` debe ser `1`; si no, responde `403` indicando que Operaciones de TuDrGroup debe autorizar el acceso.

Use el valor `token` de la respuesta como `$TOKEN`. Las rutas con API Key reciben la clave en el header `X-API-Key`; no la envíe en parámetros de URL.

### Historia clínica (Portal)

```bash
# Consultar
curl -s http://localhost:4000/api/clinical-history \
  -H "Authorization: Bearer $TOKEN"

# Alta inicial (wizard onboarding del portal) — 409 si ya existe
curl -s -X POST http://localhost:4000/api/clinical-history \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"no_allergies":true,"allergies":"Ninguna conocida","history_surgical":"Ninguna","tabaco":false}'
```

El `telemedicine_patient_id` se toma siempre del JWT (no del body).

## Paginación y respuestas

Los recursos de listado aceptan `?page=`. La página inicial es `1` y el tamaño es fijo en `10` registros.

```bash
curl -s "http://localhost:4000/api/affiliates?page=2" \
  -H "X-API-Key: $INTEGRACORP_API_KEY"
```

La respuesta de un listado tiene esta forma:

```json
{
  "success": true,
  "pagination": { "page": 2, "limit": 10, "total": 120, "totalPages": 12 },
  "data": []
}
```

Las respuestas exitosas no paginadas incluyen `success: true` y sus datos en `data`. Los errores incluyen un mensaje descriptivo y un estado HTTP apropiado.

## Errores comunes

| Código | Significado y acción |
|---|---|
| `400` | Solicitud inválida; revise body, query y tipos de archivo. |
| `401` | Falta la API Key/JWT o no es válido; renueve el token o revise el header. Credenciales de login incorrectas o sin clave en portal. |
| `403` | Acceso denegado. En login: `patient_portal_authorized` distinto de `1` (debe autorizar Operaciones TuDrGroup). |
| `404` | La ruta o el recurso solicitado no existe o no está disponible. |
| `409` | Conflicto de negocio (ej. el paciente ya tiene historia clínica al hacer `POST /api/clinical-history`). |
| `413` | El archivo supera el límite configurado de carga. |
| `429` | Se excedió el rate limit; espere antes de reintentar. |
| `500` | Error no controlado del servidor; revise los logs y la conectividad de dependencias. |

## Grupos de endpoints

- **Métricas:** dashboard nacional, corretaje, cotizaciones y afiliaciones.
- **Correos:** campaña multipart mediante `POST /api/emails/bulk`.
- **WhatsApp:** estado del proveedor, envíos masivos y prueba de cumpleaños.
- **Recursos:** afiliados, agencias, agentes, proveedores, RR. HH., telemedicina y viajes; todos con `page`.
- **Portal:** login (cédula + clave), perfil, historia clínica (GET + POST onboarding), documentos, casos, recordatorios y contactos de ayuda.

Consulte el catálogo HTML o OpenAPI para la lista completa de rutas, cuerpos y autenticación.

## Variables de entorno críticas

Parta siempre de [`.env.example`](.env.example). Antes de producción defina valores seguros para:

- `INTEGRACORP_API_KEY`: clave de las rutas internas.
- `JWT_SECRET` y `JWT_EXPIRES_IN`: firma y duración de los tokens del Portal.
- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`: conexión MySQL.

También revise `CORS_ORIGINS`, los límites de carga, SMTP y las credenciales de Ultramsg cuando aplique.

## Rendimiento

El servicio usa pool MySQL, compresión, caché en memoria, keep-alive y rate limiting. Active `ENABLE_CLUSTER=true` y ejecute `npm run start:cluster` para alta demanda. Para campañas WhatsApp, configure un único worker emisor según `.env.example`.

## Contribuir y mantener la documentación

Al crear o modificar un endpoint, actualiza en el mismo cambio:

1. `src/config/endpointsCatalog.js` (fuente de verdad).
2. `public/openapi.json` (path, security, respuestas).
3. Guía/ejemplo en `public/endpoints.html` si el flujo es complejo (multipart, batch, etc.).
4. `public/index.html` solo si es del Portal del Paciente.

Verifica abriendo `/docs/endpoints.html`, `/docs/openapi.json` y `GET /docs/api-catalog.json`.
