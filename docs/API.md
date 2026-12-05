# Contrato de la API · Botica Huánuco

Este documento es el acuerdo entre el front (Next.js) y el backend (Node). El front ya funciona con una API simulada que sigue estas mismas reglas (`src/lib/api/mock/client.ts`); cuando un endpoint real esté listo, se cambia `NEXT_PUBLIC_API_MODE=http` y el front no cambia.

Los tipos exactos están en `src/lib/api/types.ts`. Si algo cambia, se actualizan los dos archivos en el mismo commit.

## Convenciones

- Base: `NEXT_PUBLIC_API_URL`, por ejemplo `https://api.boticahuanuco.pe/api`.
- JSON en todas las respuestas, `camelCase`.
- Dinero en soles con IGV incluido, número con 2 decimales. Costos sin IGV.
- Fechas de vencimiento como `YYYY-MM-DD`. Fechas y horas como ISO 8601 con zona (`2026-10-27T15:20:00-05:00`).
- Autenticación: `Authorization: Bearer <token>`. Un 401 hace que el front cierre la sesión.
- Botica (multi-cliente): el front envía `X-Botica: <código>` (p. ej. `botica-huanuco`) en cada petición, una vez elegida la botica. El backend resuelve a qué cliente pertenecen los datos con ese header (o por subdominio).
- CORS: permitir el dominio del front y los headers `Authorization` y `X-Botica`.

### Paginación en el servidor

Las listas que pueden crecer sin límite (auditoría, kardex, clientes) se pueden pedir **por páginas**. Convención común, aditiva y compatible hacia atrás:

- Parámetros opcionales: `page` (desde 1) y `pageSize` (por defecto 25, máximo 100). Una página fuera de rango no es un error: se corrige a la última página con datos (o la 1 si no hay nada).
- Un endpoint que **ya existía** sigue respondiendo lo mismo de siempre si no recibe `page`. Con `page`, responde la misma lista recortada y trae los totales (ver cada endpoint). Los endpoints nuevos de lista (p. ej. `/audit`) siempre responden por páginas.
- La respuesta paginada de una lista simple es `Page<T>`:

```json
{ "items": [ ], "total": 187, "page": 2, "pageSize": 25 }
```

  `total` cuenta todo lo que cumple los filtros, no solo la página. Orden estable (el mismo en todas las páginas) para que no se repitan ni se salten filas.
- Hoy usan esta convención: `GET /audit`, `GET /platform/tenants`, `GET /platform/tenants/:code/payments` y `GET /account/payments` (siempre por páginas), y `GET /kardex` y `GET /customers/all` (opcional, con `page`). **Todavía sin paginar a propósito:** `GET /vouchers` y `GET /credit-notes` (la pantalla filtra por estado y tipo y cuenta pendientes sobre todo el periodo, de hasta un año; paginarlos exige filtros en el servidor, `status`, `type` y `q`, y un conteo por estado) y los reportes (se calculan sobre el periodo completo). Cuando el volumen lo pida se paginan con esta misma convención.
- Las reglas (`normalizePage`, `paginate`, `pageWindow`) están en `src/lib/domain/pagination.ts`, con pruebas; el backend puede aplicar los mismos casos.
- Los filtros se envían al servidor junto con la página (p. ej. `q`, `userId`), porque el front ya no tiene la lista completa para filtrar.

### Errores

Cualquier respuesta 4xx o 5xx trae este cuerpo. El front muestra `message` tal cual, así que debe estar en español y ser claro para el personal de la botica.

```json
{ "code": "STOCK_INSUFICIENTE", "message": "No hay stock suficiente de Amoxicilina 500 mg en este local.", "details": { "productId": 7 } }
```

| HTTP | `code` | Cuándo | Qué hace el front |
| --- | --- | --- | --- |
| 400 | `DATOS_INVALIDOS` | Falta un dato o está fuera de rango, formato incorrecto, rango de fechas de más de un año, filtro desconocido, `X-Botica` ausente o mal escrito (el `message` dice cuál) | Muestra `message` |
| 400 | `VENTA_VACIA` | `POST /sales` sin productos | Muestra `message` |
| 400 | `CAJA_CERRADA` | Venta, movimiento o cierre con la caja del local cerrada | Muestra `message`; una venta sin conexión que llega así queda como rechazo definitivo |
| 400 | `CAJA_SIN_EFECTIVO` | El egreso o retiro supera el efectivo que debe haber | Muestra `message` |
| 400 | `DIFERENCIA_SIN_MOTIVO` | Cierre de caja con diferencia de S/ 1 o más sin explicar | Muestra `message` |
| 400 | `RECETA_REQUERIDA` | Producto con receta sin número, médico o CMP | Muestra `message` |
| 400 | `DOCUMENTO_INVALIDO` | DNI o RUC no válido para el comprobante | Muestra `message` |
| 400 | `PAGO_INSUFICIENTE` | Efectivo recibido menor al total | Muestra `message` |
| 400 | `FECHA_VENCIDA` | Se intenta ingresar un lote vencido o que vence hoy | Muestra `message` |
| 400 | `LOCAL_ORIGEN_INVALIDO` | `copyMinStockFrom` apunta a un local que no existe o está desactivado | Muestra `message` |
| 401 | `NO_AUTORIZADO` | Token vencido o inválido | Cierra la sesión y pide ingresar de nuevo; las ventas en cola esperan, no se pierden |
| 401 | `PIN_INVALIDO` | Usuario o PIN incorrecto, o bloqueo por demasiados intentos (trae `details.retryAfterSeconds`) | **No** cierra la sesión; muestra `message` y limpia el PIN |
| 401 | `CREDENCIALES_INVALIDAS` | Correo o contraseña incorrectos, o bloqueo por demasiados intentos (dueño y consola) | **No** cierra la sesión; muestra "Correo o contraseña incorrectos." |
| 403 | `CUENTA_SUSPENDIDA` | Cuenta suspendida (solo lectura): se rechaza toda escritura, salvo ingreso y salida | Avisa que la cuenta está en solo lectura; las ventas en cola esperan |
| 403 | `SIN_PERMISO` | Una cuenta de local opera en otro local, el rol no puede hacer la acción o el módulo no está en el plan de la botica | Muestra `message` |
| 403 | `SIN_CONSENTIMIENTO` | Se intenta registrar un aviso a un cliente que no aceptó recibirlos | Muestra `message` |
| 404 | `BOTICA_NO_ENCONTRADA` | El código de botica no existe | En el paso del código muestra "No encontramos una botica con ese código" |
| 404 | `PRODUCTO_NO_EXISTE` | Producto eliminado, inexistente o de otra botica | Muestra `message`; en una venta sin conexión es rechazo definitivo |
| 404 | `LOTE_NO_EXISTE` | Lote inexistente o de otro local | Muestra `message` |
| 404 | `LOCAL_NO_EXISTE` | Local inexistente | Muestra `message` |
| 404 | `PROVEEDOR_NO_EXISTE` | Proveedor inexistente o inactivo | Muestra `message` |
| 404 | `TRASLADO_NO_EXISTE` | Traslado inexistente | Muestra `message` |
| 404 | `TRABAJADOR_NO_EXISTE` | Trabajador inexistente | Muestra `message` |
| 404 | `CLIENTE_NO_EXISTE` | Cliente inexistente | Muestra `message` |
| 404 | `COMPROBANTE_NO_EXISTE` | Comprobante o nota de crédito inexistente | Muestra `message` |
| 404 | `CUENTA_NO_EXISTE` | Cuenta de local inexistente | Muestra `message` |
| 409 | `STOCK_INSUFICIENTE` | No alcanzan los lotes vigentes del local (o el lote tiene menos unidades de las que salen) | Muestra `message`; una venta sin conexión queda a la vista como rechazo definitivo |
| 409 | `CLAVE_REPETIDA` | La `clientSaleId` ya se usó con una venta de otros datos | Rechazo definitivo en la cola de ventas |
| 409 | `CODIGO_DUPLICADO` | El código de barras ya lo usa otro producto | Muestra `message` |
| 409 | `DOCUMENTO_DUPLICADO` | La factura o guía de ese proveedor ya se ingresó, o ya hay un cliente con ese DNI o RUC | Muestra `message` |
| 409 | `RUC_DUPLICADO` | Ya hay un proveedor con ese RUC | Muestra `message` |
| 409 | `LOTE_CONFLICTO` | El lote ya existe en el local con otra fecha de vencimiento (o se estaba ingresando al mismo tiempo) | Muestra `message` |
| 409 | `MARCA_FUERA_DE_ORDEN` | La marca no corresponde (p. ej. salida sin entrada) | Muestra `message` |
| 409 | `CAJA_ABIERTA` | Se intenta abrir una caja que ya está abierta | Muestra `message` |
| 409 | `PAGO_REQUERIDO` | Reactivar desde la consola una cuenta suspendida cuya renovación (`renewsAt`) ya pasó: hay que registrar el pago | Muestra `message` |
| 409 | `ESTADO_INVALIDO` | La acción no corresponde al estado del traslado, del comprobante (p. ej. reenviar uno ya aceptado) o de la cuenta de una botica en la consola. También: "ya se está enviando a SUNAT" (un reenvío en curso), "se está anulando" (nota de crédito sobre un comprobante en baja), "no se puede anular: nunca llegó al proveedor" y el proveedor ya tiene ese número (reenvío de un rechazado) | Muestra `message` |
| 409 | `ANULACION_RECHAZADA` | El proveedor o SUNAT rechazó la baja del comprobante, o se pidió dar de baja la nota de crédito de una boleta (SUNAT no lo admite). No cambia nada | Muestra `message` |
| 409 | `PLAZO_VENCIDO` | Anulación de un comprobante aceptado emitido hace más de 7 días | Muestra `message` (la salida es una nota de crédito) |
| 409 | `LOCAL_INACTIVO` | Se opera (vende, ingresa, traslada, abre caja, emite) en un local desactivado | Muestra `message` |
| 409 | `LOCAL_NO_SE_PUEDE_CERRAR` | Desactivar un local con stock, caja abierta o traslados pendientes, o que es el único activo (el `message` lista los motivos) | Muestra `message` |
| 409 | `LIMITE_DEL_PLAN` | Reactivar o abrir un local por encima de `plan.maxBranches`, o bajar de plan con más locales activos que los permitidos | Muestra `message` |
| 409 | `CUENTA_PROTEGIDA` | Desactivar tu propia cuenta, quitarte el rol `admin` o dejar la botica sin un administrador activo | Muestra `message` |
| 403 | `REGISTRO_CERRADO` | `POST /public/signup` con el registro público cerrado (`SIGNUP_ENABLED=false`) | Muestra `message`; el ingreso y `/registro` ya lo avisan con `GET /public/signup-status` |
| 409 | `CODIGO_EN_USO` | `POST /public/signup`: el código de botica ya existe | Error en el campo del código |
| 409 | `CORREO_EN_USO` | `POST /public/signup`: el correo ya es dueño de otra botica | Error en el campo del correo |
| 409 | `RUC_EN_USO` | `PUT /settings/billing`: ese RUC ya está registrado en el proveedor de facturación | Muestra `message` |
| 429 | `DEMASIADAS_SOLICITUDES` | Límite de peticiones por conexión (trae `Retry-After` y `details.retryAfterSeconds`) | No cierra la sesión; muestra `message`. En la cola de ventas es reintentable |
| 5xx | `ERROR_INTERNO` | Falla inesperada del servidor; en `POST /sales/sync` va dentro de `results[].error` | Reintenta sola con espera creciente (cola de ventas) |
| 503 | `SERVICIO_NO_DISPONIBLE` | `GET /health/ready`: el servicio o la base de datos aún no responden | Reintentable |
| 503 | `PROVEEDOR_NO_DISPONIBLE` | El proveedor de facturación no responde al comunicar una baja a SUNAT (o al registrar la empresa en `PUT /settings/billing`: no se guarda nada), o ya se agotó el límite de comprobantes de su plan (también en el reenvío de un comprobante o de una nota de crédito; el `message` lo dice: "Se alcanzó el límite de comprobantes del plan…"). No se cambia nada: el comprobante queda como estaba | Muestra `message`; se puede reintentar más tarde (con el límite agotado, tras ampliar el plan) |

**Códigos que solo existen en el front** (el backend no los manda; llevan `status` 0): `SIN_CONEXION` (no se llegó al servidor o se agotó el tiempo) y `RESPUESTA_INCOMPLETA` (el lote de `POST /sales/sync` no confirmó una venta; se reintenta). Si el cuerpo del error no trae `code`, el front usa `HTTP_<status>`. El backend también lo manda cuando una excepción no pasó por `ApiError` (`HTTP_404` con "No se encontró lo que buscas.", `HTTP_405`, etc.), y un 5xx desconocido sale como `ERROR_INTERNO`.

**Reglas generales del front:** un 401 cierra la sesión salvo que el `code` sea `PIN_INVALIDO` o `CREDENCIALES_INVALIDAS`, así que el backend debe mandar siempre ese `code`. Las consultas no se reintentan en un 4xx; con 5xx o sin conexión se reintentan 2 veces. Cualquier código nuevo se muestra con su `message`, que debe estar en español.

**En la tabla pero que hoy nadie manda:** `SERIE_NO_AUTORIZADA` (`409`, `PUT /settings/branches/:id`, ver "Ajustes") sigue en el contrato para cuando el proveedor de facturación valide series, pero ni el backend ni el mock lo emiten todavía, y el front no lo trata aparte (mostraría el `message`). Tampoco se emite `TIEMPO_AGOTADO`, que la cola de ventas reconoce como reintentable: hoy un tiempo agotado llega como `SIN_CONEXION`.

#### Diferencias conocidas entre el mock y el backend

El mock ya responde igual que el backend en los códigos y estados de la tabla de arriba. Quedan solo dos diferencias, y las dos son del backend: el mock no las simula.

| Caso | Mock | Backend | Recomendación |
| --- | --- | --- | --- |
| Bloqueo por intentos fallidos de PIN o contraseña | No bloquea | `401` con el mismo `code` y `details.retryAfterSeconds` | Sin cambio en el front; el mock no necesita simularlo |
| Límite de peticiones, proveedor de facturación caído, `GET /health/ready` y correo repetido en el registro | No los emite | `429`, `503` y `409 CORREO_EN_USO` | Solo el backend los produce |

## Roles y locales

| Rol | `branchId` | Puede |
| --- | --- | --- |
| `admin` | `null` | Ver y operar en todos los locales |
| `encargado` | su local | Solo leer y escribir datos de su local |

El backend valida el local en cada endpoint que recibe `branchId`; el front también lo oculta, pero la regla de verdad está en el servidor. `user.permissions` lista los módulos que la cuenta ve (ids de `src/lib/nav.ts`).

## Endpoints de esta primera entrega

### Públicos (sin token)

`GET /public/config` → `{ pharmacy: Pharmacy, branches: Branch[], expiry: { red: 30, yellow: 90 } }`. `expiry` son los días del semáforo de vencimientos (crítico hasta `red`, por vencer hasta `yellow`). También trae `attendance: { toleranceMinutes: 10, breakMinutes: 60, overtimeAfterMinutes: 15 }` y `purchasing: { coverDays: 15, minShelfDays: 180 }`: días que cubre el pedido sugerido y vida útil mínima al recibir (menos días = advertencia). Ambos se editarán en Ajustes. `plan: { name, maxBranches, modules? }`: `modules` son los ids de módulo que incluye el plan de la botica (los mismos de `account.modules`; solo ids, sin precios ni conteos). Es aditivo y opcional: si falta, el front lo toma como "no se sabe" y no oculta nada; el ingreso oculta "Marcar asistencia del personal" cuando `modules` viene y no incluye `asistencia`. `pharmacy.legalName` (razón social) y `pharmacy.fiscalAddress` (dirección fiscal) pueden venir vacíos: significa "aún no configurado".

`GET /auth/staff` → `StaffSummary[]`. Solo nombre, rol y local, nunca el PIN.

`POST /auth/login` con `{ "userId": "u2", "pin": "1111" }` → `Session` (`{ token, user, expiresAt }`). Recomendado: bloquear 5 minutos tras 5 intentos fallidos por usuario.

`GET /public/botica/:code` → `BoticaPublic` (`{ code, name, tagline, brand, accent }`: lo mínimo para mostrar la marca antes de ingresar, sin logo). `404 BOTICA_NO_ENCONTRADA` si el código no existe. El código se escribe en minúsculas, números y guiones (3 a 40 caracteres).

`POST /auth/owner-login` con `{ "email": "dueno@botica-huanuco.pe", "password": "Clave2026!" }` → `Session` de un `admin`. `401 CREDENCIALES_INVALIDAS` si no coinciden (mismo mensaje para correo y contraseña, para no revelar cuál falló). Contraseña de mínimo 8 caracteres (`passwordError` en `src/lib/domain/auth.ts`). Guárdala con hash y bloquea tras varios intentos fallidos. El PIN (`/auth/login`) sigue siendo para el mostrador. Solo cuentas `admin` pueden ingresar por aquí.

En el mock, el dueño de ejemplo es `dueno@botica-huanuco.pe` con contraseña `Clave2026!` y el código de botica es `botica-huanuco`.

### Registro y primera configuración

`GET /public/plans` (sin token) → `PlanOffer[]`, los planes que se pueden contratar:

```json
[{ "id": "inicio", "name": "Plan Inicio", "priceMonthly": 59, "maxBranches": 1, "modules": ["panel", "pos", "caja"] }]
```

- `priceMonthly`: soles por mes **con IGV** (18 %), con 2 decimales (`round2`). Se calcula desde el precio sin IGV (`PLAN_CATALOG` en `src/lib/domain/plans.ts`).

`GET /public/signup-status` (sin token ni `X-Botica`) → `{ "enabled": boolean }`: si el registro público está abierto. El servidor lo lee de `SIGNUP_ENABLED` (sin definir = `true`, no cambia nada). Con `enabled: false` el front oculta el enlace «Crear mi botica» del ingreso y `/registro` muestra «Por ahora las boticas se crean con ayuda de nuestro equipo»; las boticas se crean desde la consola (`POST /platform/tenants`). Si la petición falla, el front la trata como abierta; un `404` (servidor sin este endpoint) ni siquiera se reporta como error: el servidor sigue siendo quien decide.

`POST /public/signup` (sin token) con `{ "boticaName", "code", "ownerName", "email", "password", "plan" }` → `Session` del dueño (`admin`, ya con sesión iniciada). Crea la botica en **prueba de 14 días** (`status: "trial"`, `trialEndsAt` = hoy + 14, día de Lima), con el plan elegido (`plan` = `id` de `PlanOffer`), un local "Principal" (serie `001`) y al dueño como único usuario. La botica nace con `ruc`, `legalName` y `fiscalAddress` vacíos (aún no configurados); se completan en el paso `botica` de la configuración inicial o en Ajustes.

- `code`: minúsculas, números y guiones (3 a 40), `isValidBoticaCode`. `409 CODIGO_EN_USO` si ya existe.
- `email` válido (`isValidEmail`); `409 CORREO_EN_USO` si otra botica ya lo usa como dueño (el backend debe garantizarlo; el mock solo ve su propia botica). Contraseña con `passwordError`.
- `400 DATOS_INVALIDOS` si falta el nombre (3 a 40 caracteres), el nombre del dueño o el plan no existe.
- Con el registro cerrado (`enabled: false`) responde `403 REGISTRO_CERRADO` sin leer el cuerpo ni crear nada.
- La contraseña se guarda con hash. Después del registro el front manda `X-Botica: <code>` como en cualquier ingreso.

`GET /setup` (solo `admin`) → `Setup` `{ "done": ["botica", "local"], "billingConfigured": false }`: `billingConfigured` es `true` cuando la facturación de la botica ya está `configurado` (ver `GET /settings/billing`); no es un paso obligatorio, solo sirve para avisar. Pasos de la primera configuración ya hechos. Pasos, en orden: `botica` (RUC, razón social, dirección fiscal y colores), `local` (datos del primer local), `series` (series de comprobantes), `usuario` (primer usuario de mostrador con PIN), `productos` (importar productos o saltar).

`POST /setup/steps/:step` (solo `admin`) → `Setup`. Marca el paso como hecho (idempotente). `400 DATOS_INVALIDOS` si el paso no existe. Una botica ya configurada (o creada antes de esta función) devuelve todos los pasos hechos.

**Mock con varias boticas:** cada botica registrada vive en su propio dato `bh.mock.v1.<code>` (la de ejemplo sigue en `bh.mock.v1`). `createMockClient` elige la botica por el código de `tenant.ts` (el mismo que el front manda en `X-Botica`) en cada llamada. Las boticas registradas en el mock no se regeneran si sube `VERSION`: se descartan.

### Sesión

`GET /auth/me` → `User`

`POST /auth/logout` → `204`

`POST /auth/change-password` con `{ "currentPassword", "newPassword" }` → `204`. Cualquier sesión con correo y contraseña (el dueño `admin`) cambia su propia contraseña; es opcional, nunca se obliga (p. ej. tras entrar con la temporal que entrega la consola). Una cuenta de mostrador que solo usa PIN no tiene contraseña: `403 SIN_PERMISO`.
- `400 CONTRASENA_ACTUAL_INCORRECTA` si la actual no coincide. Es `400` y **no** `401`: un `401` cierra la sesión en el front (ver `BACKEND.md` 8.1) y aquí el usuario solo se equivocó de contraseña.
- `400 DATOS_INVALIDOS` si la nueva no cumple `checkNewPassword` (`src/lib/domain/auth.ts`: mínimo 8 caracteres, `passwordError`, y distinta de la actual). El `message` está en español claro.
- Guarda solo el hash y nunca escribas ninguna de las dos contraseñas en registros ni en la auditoría. Auditoría: `contrasena_cambiada` (entidad `cuenta`, `after: { changed: true }`). Con la cuenta suspendida (solo lectura) responde `403 CUENTA_SUSPENDIDA`.

### Cuenta y plan

`GET /account` (cualquier sesión, para que el aviso lo vea todo el personal) → `Account`:

```json
{ "status": "trial", "trialEndsAt": "2026-11-10", "renewsAt": null, "modules": ["panel", "pos", "caja"] }
```

- `status`: `trial` (prueba), `active`, `overdue` (vencida: avisa, pero se puede operar) o `suspended` (solo lectura).
- `trialEndsAt` (solo `trial`) y `renewsAt` (cuentas que pagan: la próxima renovación, el último día cubierto por el pago): días locales `YYYY-MM-DD` (America/Lima).
- `modules`: ids de módulo del plan (los de `src/lib/nav.ts`). El front muestra solo los que están aquí y además en `user.permissions` (`allowedModules`). El backend debe rechazar también los endpoints de un módulo que el plan no incluye.
- El backend devuelve el estado ya calculado con `effectiveStatus` (`src/lib/domain/account.ts`); el front aplica la misma regla por si el dato llega viejo:
  - Una prueba cuyo `trialEndsAt` quedó atrás llega como `overdue`.
  - **Gracia de pago.** Una cuenta guardada como `active` con `renewsAt` es `active` hasta el mismo día de `renewsAt` (incluido). Desde el día siguiente es `overdue` (solo avisa, se puede operar) y, pasados 7 días (`GRACE_DAYS`), es `suspended` (solo lectura): con `renewsAt = 2026-12-01`, el 12-01 es `active`, del 12-02 al 12-08 es `overdue` y desde el 12-09 es `suspended`. Una cuenta `active` sin `renewsAt` no vence.
  - `suspended` guardado (por una acción de soporte) se respeta tal cual.
- **Cómo se renueva:** solo con un pago registrado por Digi!HME (`POST /platform/tenants/:code/payments`, ver "Consola interna"). Pagar deja la cuenta `active` y mueve `renewsAt`; no hay otra forma de mover esa fecha.
- Vive en un endpoint propio porque el estado y las fechas cambian con la facturación y no deben ser públicos. Solo los ids de módulo se repiten en `PublicConfig.plan.modules`, para que el ingreso (sin sesión) sepa si mostrar la marcación de asistencia.
- **Solo lectura:** con `suspended`, todo `POST`, `PUT`, `PATCH` y `DELETE` responde `403 CUENTA_SUSPENDIDA`, excepto `/auth/login`, `/auth/owner-login` y `/auth/logout`. Los `GET` siguen funcionando.
- Para probar en el mock: `setMockAccount({ status: "suspended" })` (exportada desde `src/lib/api/mock/client.ts`) o editar `account` dentro de `bh.mock.v1` en localStorage.

`GET /account/payments?page=1&pageSize=25` (**solo `admin`**, `403 SIN_PERMISO` para un encargado) → `Page<Payment>`: los pagos de la suscripción de la botica de la sesión, del más reciente al más antiguo (por `paidOn` y, a igual día, por `createdAt`), para mostrarlos en Ajustes > Plan. Es de solo lectura y sigue funcionando con la cuenta suspendida. Siempre por páginas (ver "Paginación en el servidor"). Los `Payment` van **sin** `boticaCode` ni `registeredBy`: la botica no ve el nombre de quien de Digi!HME registró el pago. Forma de `Payment`: ver "Pagos de la suscripción" en la consola interna.

### Panel del día (octava entrega)

`GET /dashboard?days=14` → `Dashboard`

```json
{
  "series": [{ "date": "2026-10-21", "branchId": "principal", "total": 302.4, "returns": 10, "tickets": 41 }],
  "today": [{
    "branchId": "principal", "total": 72.8, "gross": 82.8, "returns": 10, "tickets": 6,
    "byMethod": { "efectivo": 30.3, "yape": 39, "tarjeta": 3.5 },
    "byHour": [0, 0, 0, 0, 0, 0, 0, 0, 22.5, 50.3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    "topProducts": [{ "productId": 1, "units": 30, "total": 6 }]
  }]
}
```

- `series`: una fila por día **anterior a hoy** y local, del más antiguo al más reciente, **incluidos los días sin venta** (con 0) para que el gráfico no salte días. `date` en hora de Lima. `days` entre 1 y 60.
- `today`: venta desde las 00:00 de hoy (Lima). `byHour` tiene 24 posiciones (0 = 00:00–00:59). `topProducts` son los 8 de mayor importe, usando `items[].total` de las ventas.
- **Devoluciones (notas de crédito).** `total` es la venta **neta**: `gross − returns`. `gross` es lo vendido hoy y `returns` el importe (positivo) de las notas de crédito válidas emitidas hoy en ese local, aunque la venta original sea de otro día. En `series`, `total` ya viene neto y `returns` dice cuánto se devolvió ese día (la suma de `returns` de los cierres de caja del día). `byMethod`, `byHour` y `topProducts` también son netos: cada nota resta en el método de pago de la venta original, en la hora en que se emitió y en los productos devueltos (un descuento global se reparte entre los productos de la venta según su importe). Una nota rechazada o anulada por SUNAT no cuenta. `tickets` cuenta solo ventas, no notas.
- El administrador recibe todos los locales; el encargado, solo el suyo.
- Lo demás del panel (pendientes de vencimiento, stock, traslados, caja y asistencia) se arma en el front con los endpoints de cada módulo (`buildAlerts` en `src/lib/domain/dashboard.ts`).

### Catálogo e inventario

`GET /products` → `Product[]`. Catálogo compartido por los dos locales. `minStockByBranch` (opcional) es el mínimo propio de cada local, por ejemplo `{ "principal": 100, "sucursal": 50 }`; si un local no figura, vale `minStock`.

`GET /lots?branchId=principal` → `Lot[]`. Lotes con `qty > 0` del local, incluidos los vencidos (el front los muestra como "solo stock vencido"). Cada lote trae `receivedOn` (fecha de ingreso, `YYYY-MM-DD`) y `supplier` (razón social del proveedor); ambos pueden ser `null` en lotes antiguos.

`GET /stock/summary` → `{ branchId, productId, units }[]`. Stock vigente por local; lo ven todos los roles para poder sugerir traslados.

### Vencimientos (segunda entrega)

La pantalla calcula el riesgo en el front (`src/lib/domain/expiry.ts`, con pruebas) a partir de los lotes y del ritmo de venta. El backend solo entrega datos y aplica las acciones.

`GET /sales/velocity?days=30` → `ProductVelocity[]`

```json
[{ "branchId": "principal", "productId": 7, "units": 480, "days": 30 }]
```

Unidades vendidas (suma de `items[].units` de ventas no anuladas) por local y producto en los últimos `days` días. Devuelve **todos los locales** para cualquier rol, porque la pantalla sugiere trasladar un lote al local que más lo vende. Se pueden omitir los productos sin venta. `days` entre 1 y 365.

`PATCH /lots/discount` con `{ "branchId": "principal", "lotIds": [12, 15], "discount": 0.2 }` → `Lot[]` (los lotes actualizados)

- `discount` de 0 a 0.5 (`0` quita el descuento). Fuera de rango: `400 DATOS_INVALIDOS`.
- Todos los lotes deben ser de ese local, si no `404 LOTE_NO_EXISTE`. Encargado de otro local: `403 SIN_PERMISO`.
- El descuento lo aplica la venta (paso 3 de `POST /sales`), así que el punto de venta lo cobra de inmediato.

`POST /lots/:id/write-off` con `{ "type": "merma", "units": 12, "note": "Producto vencido retirado de anaquel" }` → `Lot` (actualizado)

- `type`: `merma` (baja por vencido, roto o deteriorado) o `devolucion` (canje o devolución al proveedor).
- `units` entero entre 1 y `lot.qty` (si es mayor: `409 STOCK_INSUFICIENTE`). `note` obligatorio, mínimo 3 caracteres.
- Descuenta `qty` del lote y guarda un movimiento de stock `{ branchId, productId, lotId, type, units, note, userId, at }`. Ese movimiento aparecerá en el kardex del módulo de Inventario.
- Permite lotes vencidos (es el caso principal).

### Inventario y kardex (tercera entrega)

El inventario valorizado se arma en el front con `GET /products` y `GET /lots` (`src/lib/domain/inventory.ts`, con pruebas). El backend agrega el catálogo editable y el kardex.

`POST /products` con `ProductInput` (un `Product` sin `id`) → `Product` (201)

`PUT /products/:id` con `ProductInput` → `Product`

- Solo `admin`; un encargado recibe `403 SIN_PERMISO`.
- Validación (la misma de `validateProduct` en el front): nombre, laboratorio y tipo obligatorios; `unitsPerBox ≥ 1`; si hay blíster, la caja trae blísteres completos; `priceUnit > 0`; precio de blíster o caja solo si la presentación tiene más de 1 unidad; costo con IGV menor que el precio unidad; código de barras de 8 a 14 dígitos. Error: `400 DATOS_INVALIDOS` con el primer problema en `message`.
- Código de barras repetido: `409 CODIGO_DUPLICADO`.
- No se borran productos con historial; para retirarlos de la venta llegará un campo `active` en Ajustes.

`GET /kardex?productId=7&days=30&branchId=principal` → `Kardex`

```json
{
  "productId": 7, "branchId": "principal",
  "from": "2026-09-27T10:00:00-05:00", "to": "2026-10-27T10:00:00-05:00",
  "closing": 680,
  "entries": [
    { "id": "s_91-0", "at": "2026-10-27T09:41:00-05:00", "branchId": "principal", "type": "venta", "reference": "Boleta B001-003121", "lotCode": "KD40921", "delta": -20, "userName": "Q.F. Daniel Rojas" },
    { "id": "m512", "at": "2026-10-24T09:30:00-05:00", "branchId": "principal", "type": "ingreso", "reference": "Compra a Droguería Los Andes S.A.C.", "lotCode": "KD40921", "delta": 300, "userName": "Q.F. Daniel Rojas" }
  ]
}
```

- `entries` del más reciente al más antiguo, en unidades. `delta` positivo si entra, negativo si sale.
- `type`: `ingreso`, `venta`, `merma`, `devolucion`, `ajuste`, `traslado_salida`, `traslado_ingreso`.
- `closing` es el stock actual del producto en el alcance pedido, **incluidos los lotes vencidos**. El front calcula el saldo de cada línea hacia atrás desde ese número (`kardexBalances`), así que `closing` y los movimientos tienen que cuadrar.
- Las ventas salen de `POST /sales` (una línea por ítem, con los lotes usados en `lotCode` separados por coma). Los ingresos, bajas y devoluciones salen de la tabla de movimientos.
- Sin `branchId`: todos los locales, solo `admin`. Un encargado debe mandar el suyo, si no `403 SIN_PERMISO`. `days` entre 1 y 365.
- **Por páginas (opcional):** `GET /kardex?productId=7&days=90&page=2&pageSize=20`. Sin `page` responde como se describió arriba. Con `page`, `entries` trae solo esa página (mismo orden, del más reciente al más antiguo) y la respuesta suma estos campos:

```json
{
  "closing": 680, "entries": [ ],
  "total": 143, "page": 2, "pageSize": 20,
  "pageClosing": 512,
  "summary": { "inUnits": 900, "outUnits": 220, "sold": 180, "opening": 0 }
}
```

  `total` cuenta todos los movimientos del periodo; `closing` sigue siendo el stock actual; `pageClosing` es el saldo **después del movimiento más reciente de la página** (en la página 1 es igual a `closing`; en las siguientes, `closing` menos la suma de `delta` de las páginas anteriores): con él el front calcula el saldo de cada línea de la página (`kardexView` en `src/lib/domain/inventory.ts`). `summary` trae las cifras de **todo el periodo**: entradas, salidas, unidades vendidas y saldo inicial (`opening`), para no tener que bajar todos los movimientos solo para sumarlos. El Excel del kardex se pide sin `page` (completo).

### Compras (cuarta entrega)

El pedido sugerido se calcula en el front (`suggestOrder` en `src/lib/domain/purchasing.ts`) con lotes, ritmo de venta y mínimos. La importación desde Excel se lee y valida en el front (`src/lib/excel/read-xlsx.ts`, `src/lib/domain/product-import.ts`) y usa `POST /products`, `PUT /products/:id` y `POST /purchases`; no necesita endpoint propio.

`GET /suppliers` → `Supplier[]` (todos los roles)

`POST /suppliers` y `PUT /suppliers/:id` con `SupplierInput` → `Supplier`. Solo `admin`. RUC de 11 dígitos que empieza en 10 o 20 y no repetido (`409 RUC_DUPLICADO`). Un proveedor no se borra: se marca `active: false`.

`GET /purchases?days=30&branchId=principal` → `Purchase[]`, del más reciente al más antiguo. Sin `branchId`, todos los locales (solo `admin`).

`POST /purchases` con `PurchaseRequest` → `Purchase` (201)

```json
{
  "branchId": "principal",
  "supplierId": 1,
  "document": "F001-00012345",
  "items": [{ "productId": 7, "lotCode": "AM55120", "expiresOn": "2028-09-30", "units": 200, "unitCost": 0.22 }]
}
```

En una transacción:

1. Valida que el usuario opere en ese local, que el proveedor exista y esté activo, y que `document` tenga serie y número (`F001-00012345`, `E001-123`; para stock inicial vale `INV-1`). Mismo documento del mismo proveedor: `409 DOCUMENTO_DUPLICADO`.
2. Por ítem: lote con letras, números, punto o guion (se guarda en mayúsculas); vencimiento posterior a hoy (`400 FECHA_VENCIDA`); `units` entero mayor a 0; `unitCost ≥ 0`, sin IGV. Lote repetido en el mismo ingreso: `400 DATOS_INVALIDOS`.
3. Si el lote ya existe en el local con el **mismo** vencimiento, se suman las unidades y el costo del lote queda promediado; con **otro** vencimiento, `409 LOTE_CONFLICTO`. Si no existe, se crea con `receivedOn` = hoy y `supplier` = razón social.
4. El costo del producto en el catálogo pasa a ser el de esta compra (si es mayor a 0).
5. Guarda un movimiento `ingreso` por ítem con `reference` = `Compra F001-00012345 · <proveedor>` para el kardex.
6. Devuelve la compra con `lotId` y `subtotal` por ítem, `subtotal`, `igv` (18 %) y `total`.

### Traslados (quinta entrega)

Estados: `solicitado` (pedido, sin mover stock) → `en_transito` (salió del origen) → `recibido`. Desde `solicitado` o `en_transito` se puede pasar a `anulado`. Las sugerencias se calculan en el front (`suggestTransfers` en `src/lib/domain/transfers.ts`) con `GET /stock/summary`, `GET /sales/velocity` y los lotes visibles.

`GET /transfers?days=30` → `Transfer[]`, del más reciente al más antiguo. Trae los creados en los últimos `days` días **y todos los que siguen en curso**, aunque sean más antiguos. El encargado solo ve los que salen o llegan a su local.

`POST /transfers` (envío directo) con `TransferSendRequest` → `Transfer` en `en_transito` (201)

```json
{ "fromBranchId": "principal", "toBranchId": "sucursal", "note": "Lo lleva el motorizado", "items": [{ "productId": 7, "units": 200 }, { "productId": 18, "units": 30, "lotId": 152 }] }
```

- Solo quien opera en el origen (`403 SIN_PERMISO`). Origen y destino distintos.
- Sin `lotId`, se reparte por **FEFO** entre lotes vigentes del origen; con `lotId`, sale de ese lote. Si no alcanza, `409 STOCK_INSUFICIENTE` y no se mueve nada.
- Descuenta los lotes del origen y guarda un movimiento `traslado_salida` por lote (`reference`: `Traslado T-0005 a Sucursal`). `items[]` trae `lotId`, `lotCode`, `expiresOn` y `unitCost` de cada lote.

`POST /transfers/requests` (pedido) con `TransferAskRequest` → `Transfer` en `solicitado` (201). Solo quien opera en el **destino**. Guarda `requested` y no mueve stock.

`POST /transfers/:id/dispatch` → `Transfer` en `en_transito`. Solo el origen. Reparte `requested` por FEFO **con lo que haya** (si falta, despacha menos); si no hay nada, `409 STOCK_INSUFICIENTE`. Registra las salidas como en el envío directo.

`POST /transfers/:id/receive` → `Transfer` en `recibido`. Solo el destino. Cada ítem entra al destino con el **mismo lote y vencimiento**: si el lote ya existe ahí con igual vencimiento se suma (costo promediado), si no se crea con `receivedOn` = hoy y el mismo proveedor. Mismo código con otro vencimiento: `409 LOTE_CONFLICTO`. Guarda `traslado_ingreso` por lote.

`POST /transfers/:id/cancel` con `{ "reason": "Cantidad equivocada" }` → `Transfer` en `anulado`. Un pedido lo anula el origen o el destino; un envío en camino, solo el origen. Si estaba en camino, las unidades vuelven a los lotes de origen con un movimiento `ajuste` (`Traslado T-0005 anulado: vuelve al stock`). Motivo obligatorio (mínimo 3 caracteres).

Código del traslado: `T-` y el id con 4 dígitos (`T-0012`). El administrador puede hacer todo en cualquier local.

### Clientes y recompras (novena entrega)

`Customer` ahora trae `treatments: [{ productId, everyDays }]` (medicamentos de uso continuo con su ciclo), `contactConsent` (aceptó recibir avisos), `notes` y `createdAt`. Reemplaza a `chronicProductIds`. Validación (la misma de `validateCustomer`): nombre de 3 letras o más; DNI de 8 dígitos y RUC válido, ambos sin repetir; para marcar `contactConsent` hace falta un celular peruano (9 dígitos que empiezan en 9); medicamentos sin repetir y ciclo de 1 a 365 días.

`GET /customers/all` → `CustomerSummary[]`: todos los clientes con `purchases`, `totalSpent`, `totalReturned` y `lastPurchaseAt`. `totalSpent` es **neto**: ya descuenta lo devuelto con notas de crédito (`totalReturned`, que es positivo). Una compra devuelta por completo no cuenta en `purchases`. Declárala antes de `/customers/:id`.

`GET /customers/all?q=rosa&page=1&pageSize=25` → `Page<CustomerSummary>` (ver "Paginación en el servidor"). Con `page`, la misma cartera pero recortada y con la búsqueda hecha en el servidor: `q` coincide con el nombre (sin importar mayúsculas) o, si trae números, con los dígitos del DNI, RUC o celular (`matchesCustomer` en `src/lib/domain/customers.ts`). Orden: compra más reciente primero y, al final, quienes nunca compraron, por nombre (`byRecentPurchase`). Sin `page` responde el arreglo completo de siempre, que las recompras siguen usando.

`PUT /customers/:id` con `CustomerInput` → `Customer`. Los puntos no se editan aquí: los suma la venta (1 por cada S/ 10).

`GET /customers/:id/purchases` → `CustomerPurchase[]`: las ventas con ese cliente, de la más reciente a la más antigua, máximo 50. Con notas de crédito válidas, `total` e `items` ya vienen sin lo devuelto y `returned` trae el importe devuelto (se omite si no hubo notas). Una venta devuelta por completo no aparece. Estas mismas compras alimentan `GET /customers/refills`: lo devuelto no cuenta como última compra del producto. Lo que se devolvió por un descuento global baja `total`, pero no cambia `items`.

`GET /customers/refills` → `RefillInfo[]`: una fila por cliente y tratamiento, con la fecha de la última venta que incluyó ese producto (`lastPurchaseAt`, `null` si nunca), las unidades de esa compra y el último aviso registrado. El estado (atrasado, hoy, pronto, al día) lo calcula el front con `refillRows`.

`POST /customers/:id/contacts` con `{ "productId": 17, "channel": "whatsapp", "note": "" }` → `204`. Guarda que se avisó al cliente (fecha, canal y usuario) para no repetirlo en 5 días. Sin consentimiento: `403 SIN_CONSENTIMIENTO`.

El mensaje de WhatsApp lo arma el front (`refillMessage`) y lo abre con `wa.me` en el celular o la computadora del local: no hace falta la API de WhatsApp Business. El mensaje nombra el medicamento pero nunca la enfermedad.

### Caja (sexta entrega)

Un turno de caja por local: se abre con un fondo, acumula ventas y movimientos, y se cierra con un arqueo. Los cálculos están en `src/lib/domain/cash.ts`, en céntimos enteros para evitar errores de redondeo; el backend debe usar `DECIMAL` o céntimos, nunca `float`.

> Rutas: declara `GET /cash/closings` **antes** de `GET /cash/:branchId` para que `closings` no se tome como un local.

`GET /cash/:branchId/summary` → `CashSummary`

```json
{
  "session": { "branchId": "principal", "open": true, "openedAt": "2026-10-27T08:00:00-05:00", "openedBy": "Q.F. Daniel Rojas", "openingAmount": 150 },
  "sales": [{ "id": "s_91", "number": "B001-003141", "createdAt": "2026-10-27T10:42:00-05:00", "total": 18.5, "method": "efectivo", "sellerName": "Q.F. Daniel Rojas", "hasPrescription": false }],
  "totals": { "efectivo": 93.4, "yape": 29.4, "tarjeta": 3.5, "tickets": 20 },
  "returns": { "efectivo": 6.5, "yape": 0, "tarjeta": 0, "count": 1 },
  "returnRows": [{ "id": "nc_1", "number": "BC01-000001", "voucherNumber": "B001-003141", "issuedAt": "2026-10-27T12:10:00-05:00", "total": 6.5, "method": "efectivo", "userName": "Q.F. Daniel Rojas" }],
  "movements": [{ "id": 1, "at": "2026-10-27T11:00:00-05:00", "type": "egreso", "amount": 12, "note": "Movilidad", "userName": "Q.F. Daniel Rojas" }],
  "expected": 224.9
}
```

- `sales`: ventas del local desde `openedAt`, de la más reciente a la más antigua.
- `expected` = fondo + ventas en efectivo − devoluciones en efectivo + ingresos − egresos − retiros. El efectivo de la venta es su `total`, porque el vuelto ya se entregó.
- `totals` es lo **vendido** (bruto) por método. `returns` son las notas de crédito válidas emitidas **durante este turno** (`issuedAt` desde `openedAt`, en este local), sumadas por el método de pago de la **venta original**, y `count` cuántas son. `returnRows` las lista, la más reciente primero. Venta neta del turno = `totals − returns`.
- Solo `returns.efectivo` baja `expected`: el reembolso en efectivo sale de la caja del turno en que se emite la nota (no importa la fecha de la venta). Lo devuelto por Yape o tarjeta no toca el efectivo, pero se muestra como devolución en el resumen y en el cierre.
- Una nota rechazada o anulada por SUNAT no cuenta. Si la caja está cerrada cuando se emite la nota, no resta de ningún turno (conviene abrir caja antes de devolver efectivo).
- Con la caja cerrada: `session.open = false`, listas vacías, `returns` en 0 y `expected = 0`.

`POST /cash/:branchId/movements` con `{ "type": "egreso", "amount": 7.5, "note": "Agua para el local" }` → `CashMovement` (201)

- `type`: `egreso` (pago menor), `retiro` (se saca efectivo para depósito o entrega) o `ingreso` (se agrega sencillo).
- Caja abierta (`400 CAJA_CERRADA`). Monto mayor a 0, con 2 decimales como máximo y hasta 10 000; motivo de al menos 3 caracteres.
- Un egreso o retiro no puede superar `expected`: `400 CAJA_SIN_EFECTIVO`.

`POST /cash/:branchId/close` con `CashCloseRequest` → `CashClosing` (201)

```json
{ "counted": 228.9, "denominations": { "100": 2, "20": 1, "5": 1, "2": 1, "0.5": 1, "0.2": 2 }, "note": "" }
```

- Si llegan `denominations`, el servidor recalcula `counted` con ellas.
- `difference = counted − expected` (negativo: faltante; positivo: sobrante). Con una diferencia de S/ 1 o más en valor absoluto, `note` es obligatoria (mínimo 5 caracteres); si falta, `400 DIFERENCIA_SIN_MOTIVO`.
- Guarda el cierre con totales por método (`sales`, lo vendido), `returns` (devoluciones del turno por método, con `count`; mismo cálculo que en el resumen), egresos, retiros, ingresos, arqueo y movimientos, y deja la caja cerrada. `expected` ya descuenta las devoluciones en efectivo. Desde ahí `POST /sales` responde `CAJA_CERRADA` hasta que se vuelva a abrir.

`GET /cash/closings?days=30&branchId=principal` → `CashClosing[]`, del más reciente al más antiguo. Sin `branchId`, todos los locales (solo `admin`).

### Asistencia (séptima entrega)

Cada trabajador marca en el equipo del local con su **PIN personal** (distinto del PIN de las cuentas). La marcación funciona **sin sesión**, desde la pantalla de ingreso o desde la barra superior, porque el primero en llegar abre el local antes de que el Q.F. inicie sesión. Los cálculos (estado del día, tardanza, horas, extra, puntualidad) están en `src/lib/domain/attendance.ts` con pruebas.

Reglas que usa el front:

- **Tardanza:** entrada más de `toleranceMinutes` después de la hora de ingreso.
- **Horas trabajadas:** suma de tramos entrada → salida menos refrigerios marcados. Si en una jornada de más de 5 horas no marcó refrigerio, se descuentan `breakMinutes`.
- **Horas extra:** trabajadas − (horario − `breakMinutes`), si pasa de `overtimeAfterMinutes`.
- **Estados:** en turno, en refrigerio, salió, aún no entra, no ha marcado, falta, sin marca de salida y descanso.
- **Orden de marcas:** entrada → (inicio y fin de refrigerio, una vez) → salida. Después de la salida se puede volver a entrar (turno partido).

**Públicos** (sin token; limita a 10 intentos por minuto por trabajador):

`GET /public/attendance/workers?branchId=principal` → `KioskWorker[]`: trabajadores **activos** del local con su horario y sus marcas de hoy (`today: [{ type, at }]`). Nunca el PIN.

`POST /public/attendance/clock` con `{ "workerId": "w2", "pin": "4102", "type": "entrada" }` → `AttendanceMark` (201)

- PIN incorrecto o trabajador inactivo: `401 PIN_INVALIDO`.
- La hora la pone el **servidor**, en hora de Lima. Si `type` no es la que toca según las marcas de hoy: `409 MARCA_FUERA_DE_ORDEN`, con lo que sí corresponde en el `message`.

**Solo `admin`** (un encargado recibe `403 SIN_PERMISO`):

`GET /attendance/workers` → `Worker[]` (activos e inactivos, sin PIN)

`POST /attendance/workers` y `PUT /attendance/workers/:id` con `WorkerInput` → `Worker`. Nombre de al menos 3 letras y no repetido, cargo, local válido, horario `HH:MM` con la salida después de la entrada y al menos un día. PIN de 4 dígitos, obligatorio al crear; al editar, vacío = no cambia. Guárdalo con hash. No se borran trabajadores: se desactivan.

`GET /attendance/marks?from=2026-09-28&to=2026-10-27&branchId=principal` → `AttendanceMark[]`. Fechas locales, ambas incluidas, máximo un año. Sin `branchId`, todos los locales.

`POST /attendance/marks/manual` con `{ "workerId": "w3", "type": "salida", "at": "2026-10-24T22:05:00-05:00", "note": "Olvidó marcar; confirmado por cámaras" }` → `AttendanceMark` con `manual: true` y `registeredBy` = el administrador. No puede ser en el futuro ni de hace más de 60 días; motivo de al menos 5 caracteres. Las marcas no se editan ni se borran: se corrigen agregando otra.

### Clientes

`GET /customers?q=texto` → `Customer[]` (máximo 8, busca por nombre, DNI o RUC)

`POST /customers` con `{ name, dni?, ruc?, phone?, contactConsent? }` → `Customer`

El resto de clientes está en la sección **Clientes y recompras**, más abajo.

### Caja

`GET /cash/:branchId` → `CashSession` (`{ branchId, open, openedAt, openedBy, openingAmount }`)

`POST /cash/:branchId/open` con `{ "amount": 150 }` → `CashSession`. Fondo entre 0 y 5000. Si ya está abierta: `409 CAJA_ABIERTA`.

El resto de la caja está en la sección **Caja**, más abajo.

### Ventas

`POST /sales` con `SaleRequest` → `Sale` (201)

```json
{
  "branchId": "principal",
  "items": [
    { "productId": 1, "presentation": "blister", "qty": 2 },
    { "productId": 7, "presentation": "unidad", "qty": 3 }
  ],
  "payment": { "method": "efectivo", "received": 20 },
  "document": { "type": "boleta", "customerDocId": "40125588", "customerName": "Rosa Huamán" },
  "customerId": 1,
  "prescription": { "number": "R-55821", "doctor": "Dra. Lucía Fernández", "cmp": "45123" }
}
```

Lo que el backend hace al registrar la venta, en una transacción:

1. Valida que la caja del local esté abierta y que el usuario pueda operar en ese local.
2. Por cada ítem calcula `units = qty × unidades de la presentación` y reparte por **FEFO**: lotes del local con stock, no vencidos, del que vence primero al último. Si no alcanzan, `409 STOCK_INSUFICIENTE`.
3. Aplica el descuento de cada lote (`lot.discount`) ponderado por unidades.
4. Exige receta si algún producto no es `libre`. Los controlados los dispensa un químico farmacéutico (las cuentas de local lo son).
5. Valida el comprobante: boleta con DNI de 8 dígitos (obligatorio desde S/ 700); factura con RUC de 11 dígitos que empiece en 10 o 20 y razón social.
6. Asigna el correlativo de la serie del local (`B001-000123`, `F002-000045`), descuenta los lotes, suma puntos al cliente (1 punto por cada S/ 10) y envía el comprobante al proveedor de facturación electrónica.
7. Devuelve la venta con los lotes usados en cada línea (`items[].lots`).

Las reglas de los pasos 2, 3 y 5 están en `src/lib/domain/pharmacy.ts` con pruebas en `pharmacy.test.ts`. Conviene que el backend use los mismos casos de prueba.

#### Clave de idempotencia (`clientSaleId`) y ventas sin conexión

El punto de venta puede quedarse sin internet. Para no perder ni duplicar ventas, el front genera una **clave por venta** y la envía en el cuerpo de `POST /sales`:

| Campo | Tipo | Cuándo viene | Qué hace el backend |
| --- | --- | --- | --- |
| `clientSaleId` | string (UUID; 8 a 64 caracteres `A-Za-z0-9_-`) | Siempre en ventas nuevas del front | Guarda la clave con la venta (`unique` por botica). Si llega otra vez, **devuelve la venta original** (mismo `id` y `number`) sin tocar stock, caja ni correlativo. |
| `soldAt` | ISO 8601 | Solo en ventas cobradas sin conexión | Es la hora real del cobro: va en `createdAt` de la venta. Se rechaza con `400 DATOS_INVALIDOS` si no es una fecha o está más de 5 minutos en el futuro. Sin este campo vale la hora del servidor. |
| `offlineTicket` | string (`OFF-0001`) | Solo en ventas cobradas sin conexión | Es el número provisional del ticket que se entregó al cliente. Se guarda en la venta (`Sale.offlineTicket`) para poder relacionarlo con el comprobante oficial. No reemplaza al correlativo: el número oficial (`B001-000123`) lo asigna el backend al registrar. |

Reglas de idempotencia:

1. Repetir `POST /sales` con la misma `clientSaleId` y los mismos datos (local e ítems: producto, presentación y cantidad) devuelve la venta original. Respuesta `200` (la primera vez es `201`).
2. La misma clave con otros datos es `409 CLAVE_REPETIDA`: no se registra nada.
3. La búsqueda por clave va **antes** de validar caja y stock: una venta ya registrada se puede reenviar aunque la caja ya se haya cerrado o el stock haya cambiado.
4. `Sale.clientSaleId` y `Sale.offlineTicket` vuelven en la respuesta (`null` si la venta no los traía).
5. El front reutiliza la misma clave si un intento quedó sin respuesta (corte de internet o tiempo agotado), así el reintento no duplica la venta aunque el servidor sí la haya recibido.

#### `POST /sales/sync` · envío en lote de ventas sin conexión

Cuando vuelve la conexión, el front envía en orden de cobro (FIFO) las ventas guardadas, hasta 50 por llamada.

```json
{
  "sales": [
    { "clientSaleId": "7f0c2e6e-6a3e-4f43-9d9a-2f7f9f8b1a10", "soldAt": "2026-11-02T10:15:00-05:00", "offlineTicket": "OFF-0001",
      "branchId": "principal", "items": [{ "productId": 1, "presentation": "unidad", "qty": 2 }],
      "payment": { "method": "efectivo", "received": 10 }, "document": { "type": "boleta" } }
  ]
}
```

Respuesta `200` con **un resultado por venta, en el mismo orden** (`SaleSyncResponse`):

```json
{
  "results": [
    { "clientSaleId": "7f0c2e6e-…", "status": "created", "sale": { "id": "s_…", "number": "B001-000124", "offlineTicket": "OFF-0001" } },
    { "clientSaleId": "a1b2c3d4-…", "status": "replayed", "sale": { "id": "s_…", "number": "B001-000120" } },
    { "clientSaleId": "9e8d7c6b-…", "status": "failed", "error": { "code": "STOCK_INSUFICIENTE", "message": "No hay stock suficiente de Amoxicilina 500 mg en este local." } }
  ]
}
```

- `created`: se registró ahora. `replayed`: la clave ya existía y se devuelve la venta original (no se descontó nada). `failed`: rechazada por una regla; trae el mismo `error` que daría `POST /sales` (`STOCK_INSUFICIENTE`, `CAJA_CERRADA`, `RECETA_REQUERIDA`, `DOCUMENTO_INVALIDO`, `PAGO_INSUFICIENTE`, `PRODUCTO_NO_EXISTE`, `SIN_PERMISO`, `CLAVE_REPETIDA`, `DATOS_INVALIDOS`).
- Se procesan **de una en una y en el orden recibido**, cada una en su propia transacción (los correlativos salen en ese orden). Una venta rechazada **no frena ni revierte** a las demás.
- Las validaciones son las de `POST /sales` (pasos 1 a 7 de arriba). Si una venta falla por un error pasajero del servidor, devolver `status: "failed"` con `code: "ERROR_INTERNO"`: el front la reintenta sola. Cualquier otro código lo toma como rechazo definitivo y la deja a la vista para que el administrador la reintente o la descarte.
- Errores que afectan a **todo** el lote (respuesta HTTP sin `results`): `401 NO_AUTORIZADO` y `403 CUENTA_SUSPENDIDA` (el front espera sin perder las ventas), `400 DATOS_INVALIDOS` (lote vacío, de más de 50 ventas o con formato inválido) y 5xx (el front reintenta con espera creciente: 5 s, 10 s, 20 s… hasta 5 min). El lote sigue siendo seguro de repetir entero gracias a `clientSaleId`.
- Una venta del lote que no aparezca en `results` se considera no confirmada y se vuelve a enviar.

**Qué hace el front** (`src/lib/domain/offline-sales.ts`, con pruebas):

- Sin conexión (o si falla la red al cobrar) guarda la venta en una cola persistente del equipo (IndexedDB; si no hay, localStorage), con la clave, `soldAt` y un ticket provisional `OFF-0001`, `OFF-0002`… (serie por equipo y botica, nunca se reutiliza). El ticket impreso dice "Ticket provisional · sin valor tributario".
- Envía solo al volver la conexión (evento `online` y reintento cada 20 s) o con **Sincronizar ahora**, en orden FIFO. Una venta solo sale de la cola cuando el backend la confirmó.
- Descuenta localmente del stock lo vendido sin conexión (FEFO) para no vender dos veces el mismo lote mientras tanto.
- Con la cuenta en solo lectura (`CUENTA_SUSPENDIDA`) no envía y conserva las ventas hasta que se reactive.

### Reportes

La pantalla es del administrador. El endpoint acepta también a una cuenta de local, pero solo para su propio local (otro `branchId` → `403 SIN_PERMISO`; sin `branchId` → su local).

`GET /reports/sales?from=2026-10-01&to=2026-10-27&branchId=principal` → `SalesReportLine[]`. Una fila por línea de venta del periodo, fechas locales (America/Lima) y ambas incluidas, máximo 370 días (`400 DATOS_INVALIDOS`). Sin `branchId`, todos los locales.

```json
{
  "saleId": "s-1042", "number": "B001-000123", "at": "2026-10-26T10:15:00-05:00",
  "branchId": "principal", "sellerName": "Principal", "method": "efectivo", "documentType": "boleta",
  "customerId": 1, "productId": 7, "presentationLabel": "Blíster", "qty": 2, "units": 20,
  "total": 9.6, "cost": 3.8, "discount": 0,
  "prescription": { "number": "R-55821", "doctor": "Dra. Lucía Fernández", "cmp": "45123" }
}
```

- `total` es lo cobrado por la línea, con IGV y después del descuento. `cost` es el costo sin IGV de los lotes que salieron (FEFO), no el costo de lista.
- `discount` es el descuento promedio aplicado (0..1). `prescription` va en todas las líneas de una venta con receta; el front arma el libro de recetas solo con los productos que la requieren.
- Las anuladas (comunicación de baja) no se incluyen.
- `kind` (opcional): `"venta"` (si falta, es una venta) o `"devolucion"`. El servidor agrega **una fila `devolucion` por cada línea de cada nota de crédito válida** (no rechazada ni anulada) cuyo `at` (fecha de **emisión de la nota**, no de la venta) cae en el rango. Ahí `number` es el de la nota, `saleId`, `method`, `sellerName`, `documentType` y `customerId` son los de la venta original, `prescription` es `null`, y `qty`, `units`, `total` y `cost` van en **negativo**.
- Nota por ítem (07) y total (01, 06): una fila por producto devuelto con su `total`. Con devolución de stock (`returnedToStock`), `cost` es el costo de las unidades devueltas **a precio del lote de origen** (las unidades vuelven a los lotes en el orden en que salieron); sin devolución de stock, `cost` es 0 (resta venta, no costo). Descuento global o disminución (04, 09): sin productos; el importe se reparte entre las líneas de la venta según su `total` (en céntimos, sin perder ni inventar centavos), con `qty`, `units` y `cost` en 0.

El front calcula todo lo demás con `src/lib/domain/reports.ts` (pruebas en `reports.test.ts`): venta sin IGV = total / 1,18; utilidad = venta sin IGV − costo; margen = utilidad / venta sin IGV; agrupación por producto, laboratorio, tipo, local, vendedor y pago; venta por día; productos con stock sin venta en el periodo (usa `GET /lots`); libro de recetas; comparación con el periodo anterior de la misma duración. Como las devoluciones vienen en negativo, `totalsOf` y todas las agrupaciones ya dan cifras **netas**; además `totalsOf` entrega `gross` (lo vendido), `returns` (lo devuelto, positivo) y `total = gross − returns`. `tickets` cuenta solo ventas; las devoluciones no entran al libro de recetas ni cuentan como venta de un producto para "sin movimiento". Reglas en `src/lib/domain/returns.ts` (pruebas en `returns.test.ts`). Si el volumen crece, el backend puede ofrecer después los mismos cortes ya agrupados sin cambiar la pantalla.

### Ajustes

Todo es solo para el administrador (`403 SIN_PERMISO`). Los datos de la botica, los locales y las reglas se leen con `GET /public/config`; el front actualiza esa configuración al guardar, y los demás equipos la ven al volver a leerla (cada 10 minutos o al recargar). Las validaciones están en `src/lib/domain/settings.ts` (pruebas en `settings.test.ts`).

`PUT /settings/pharmacy` con `Pharmacy` → `Pharmacy`. `Pharmacy` trae `legalName` (razón social, hasta 100 caracteres) y `fiscalAddress` (dirección fiscal, hasta 120); ambos son opcionales y vacío significa "aún no configurado": el ticket de 80 mm imprime entonces `name` y la dirección del local. Nombre de 3 a 40 caracteres, lema hasta 60, RUC de 11 dígitos que empiece en 10 o 20, colores `#RRGGBB` (se guardan en mayúsculas). El color principal debe tener contraste de al menos 4,5 con texto blanco (fórmula WCAG), porque va de fondo en botones y barra lateral.

**Facturación electrónica (SUNAT) de la botica.** Cada botica registra su propia empresa ante el proveedor de facturación; el backend guarda solo las credenciales que devuelve el proveedor (cifradas) y **nunca** la clave SOL, el certificado ni su contraseña: no se guardan, no se registran en logs ni en la auditoría. Módulo `ajustes`, solo `admin` (`403 SIN_PERMISO` para una cuenta de local) y con la cuenta suspendida la escritura responde `403 CUENTA_SUSPENDIDA`. Las validaciones están en `src/lib/domain/billing-settings.ts` (pruebas en `billing-settings.test.ts`); conviene que el backend use los mismos casos.

`GET /settings/billing` → `BillingSettings`:

```json
{ "status": "configurado", "environment": "beta", "ruc": "20609876543", "ubigeo": "150101", "solUser": "MODDATOS", "certificateName": "certificado.pfx", "configuredAt": "2026-12-03T15:20:00.000Z" }
```

- `status`: `"sin_configurar"` o `"configurado"`. Sin configurar, `environment`, `ruc`, `ubigeo`, `solUser`, `certificateName` y `configuredAt` son `null`.
- `environment`: `"beta"` (pruebas) o `"production"`. Producción requiere la licencia del proveedor de facturación (decisión comercial, no de código).
- Nunca devuelve la clave SOL, el certificado, la contraseña del certificado ni las credenciales del proveedor.

`PUT /settings/billing` con `BillingSettingsRequest` → `BillingSettings` (el estado ya guardado):

```json
{ "ubigeo": "150101", "solUser": "MODDATOS", "solPassword": "…", "certificate": { "name": "certificado.pfx", "base64": "MIIK…" }, "certificatePassword": "…", "environment": "beta" }
```

- `ubigeo`: 6 dígitos (distrito del domicilio fiscal). `solUser`: 3 a 20 caracteres. `solPassword`: 1 a 50. `certificate.name` termina en `.pfx` o `.p12` (sin distinguir mayúsculas) y `certificate.base64` es el archivo en base64 (JSON simple, sin multipart; el backend sube el límite del cuerpo solo en esta ruta, unos 256 kb). `certificatePassword`: 1 a 100. `environment`: `beta` o `production`.
- El **RUC, la razón social y la dirección fiscal no se envían**: el backend los lee de los datos de la botica (`PUT /settings/pharmacy`). Si el RUC falta o no es válido (11 dígitos que empiecen en 10 o 20) responde `400 DATOS_INVALIDOS` con un `message` que pide completar primero Ajustes > Botica.
- **Un segundo `PUT` no es error:** si la botica ya está `configurado`, actualiza la clave SOL, el certificado y el ambiente de la misma empresa (no hay `409 ESTADO_INVALIDO`). Si el RUC de la botica cambió desde el registro, se registra como una empresa nueva.
- Errores: `400 DATOS_INVALIDOS` (campo con formato inválido, certificado ilegible o vencido, contraseña del certificado incorrecta, ubigeo inválido, RUC faltante; el `message` dice cuál, en español claro), `409 RUC_EN_USO` (ese RUC ya está registrado en el proveedor de facturación), `503 PROVEEDOR_NO_DISPONIBLE` (el proveedor no responde; no se guarda nada y se puede reintentar) y `403 SIN_PERMISO` / `403 CUENTA_SUSPENDIDA`.
- Auditoría: `facturacion_configurada` (entidad `facturacion`; `after`: `ruc`, `environment`; **nunca** secretos).
- **Mientras no esté configurada**, las ventas se completan igual y sus comprobantes quedan `pendiente`; se envían solos a SUNAT cuando la botica termina de configurar su facturación.
- `GET /setup` agrega `billingConfigured: boolean` (ver "Registro y primera configuración"). `GET /public/config` **no** trae nada de facturación.

**Locales.** `GET /public/config` trae `branches` (solo activos: donde se vende, se traslada y se elige), `closedBranches` (desactivados, solo para nombrarlos en el historial) y `plan`: `{ "name": "Plan Crece", "maxBranches": 3, "modules": ["panel", "pos"] }`, que define Digi!HME según lo contratado. Cada `Branch` lleva `active`.

`POST /settings/branches` con `BranchCreateInput` → `{ branch, account }` (201):

```json
{ "name": "Sucursal Amarilis", "address": "Jr. Huallayco 120", "series": "003", "account": { "name": "Q.F. Ana Paz", "pin": "4826" } }
```

- `409 LIMITE_DEL_PLAN` si ya hay `maxBranches` locales activos.
- El backend genera el `id` a partir del nombre (`sucursal-amarilis`; si existe, `-2`, `-3`…) y lo deja fijo aunque el nombre cambie después.
- Mismas reglas de nombre, dirección y serie que al editar (la serie no puede repetir la de ningún local, tampoco de uno desactivado).
- `account` es opcional (`null` = no se crea): cuenta de local para ese local, con las reglas de cuentas de abajo.
- El local nace sin stock, con la caja cerrada y numeración desde 1. Su stock mínimo por producto es el general (`minStock`) hasta que se ajuste.
- `copyMinStockFrom` es opcional (id de un local activo, por ejemplo `"principal"`): el backend copia al local nuevo el stock mínimo por producto de ese local (`minStockByBranch`); si un producto no tiene mínimo propio allí, el local nuevo recibe su `minStock` general. Solo se copian los mínimos, nunca el stock. Si el local no existe o está desactivado: `400 LOCAL_ORIGEN_INVALIDO`. Sin el campo, el local nuevo sigue usando el `minStock` de cada producto.

`POST /settings/branches/:id/deactivate` con `{ "reason": "Cierre del local" }` → `Branch` con `active: false`.

- `409 LOCAL_NO_SE_PUEDE_CERRAR` (con todas las razones en el mensaje) si es el único activo, si le queda stock (vigente o vencido), si su caja está abierta o si tiene traslados `solicitado` o `en_transito`.
- Desactiva también sus cuentas de local y sus trabajadores, y cierra sus sesiones.
- No borra nada: ventas, cierres, kardex y marcas siguen en los reportes. Ninguna operación acepta un local desactivado (`409 LOCAL_INACTIVO`): ventas, caja, compras, traslados, marcación, cuentas y trabajadores nuevos.

`POST /settings/branches/:id/activate` → `Branch` con `active: true`. `409 LIMITE_DEL_PLAN` si no hay cupo. Sus cuentas y trabajadores siguen desactivados hasta que el administrador los reactive.

`PUT /settings/branches/:id` con `{ "name": "Sucursal", "address": "Av. Canto Grande 3150", "series": "002" }` → `Branch`. Nombre de 3 a 24 caracteres y no repetido, dirección, serie de 3 dígitos (001 a 999) que no use otro local. Al cambiar la serie, la numeración continúa desde el último comprobante emitido en esa serie por ese local (desde 1 si es nueva). La serie debe estar autorizada en SUNAT y en el proveedor de facturación; el backend puede rechazarla con `409 SERIE_NO_AUTORIZADA`. 

`GET /settings/series` → `BranchSeries[]` (activos y desactivados): `{ branchId, series, lastBoleta, lastFactura }`, el último correlativo emitido en la serie actual (la pantalla muestra el siguiente).

`PUT /settings/rules` con `{ expiry, purchasing, attendance }` → lo mismo. Rangos (enteros): `expiry.red` 7–180, `expiry.yellow` 15–365 y mayor que `red`, `purchasing.coverDays` 3–90, `purchasing.minShelfDays` 0–730, `attendance.toleranceMinutes` 0–30, `attendance.breakMinutes` 0–120, `attendance.overtimeAfterMinutes` 0–120.

`GET /settings/accounts` → `StaffAccount[]` (`{ id, name, role, branchId, active }`, sin PIN; incluye las desactivadas).

`POST /settings/accounts` y `PUT /settings/accounts/:id` con `AccountInput` → `StaffAccount`:

```json
{ "name": "Q.F. Ana Paz", "role": "encargado", "branchId": "sucursal", "pin": "4826", "active": true }
```

- Nombre de al menos 3 letras y no repetido. `branchId` obligatorio para `encargado`; para `admin` se guarda `null`.
- PIN de 4 dígitos, obligatorio al crear; al editar, vacío = no cambia. No se aceptan PIN repetidos (`7777`) ni seguidos (`1234`, `6543`). Guárdalo con hash.
- `409 CUENTA_PROTEGIDA` si el cambio dejaría sin administrador activo, o si el administrador intenta desactivarse o quitarse el rol a sí mismo.
- Al cambiar el PIN, el rol o el local de otra cuenta, o al desactivarla, se invalidan sus sesiones abiertas.
- Las cuentas desactivadas no salen en `GET /auth/staff` y no pueden ingresar. No se borran.

### Comprobantes electrónicos (SUNAT)

Pantalla `Comprobantes` (módulo `comprobantes`, incluido en todos los planes). El administrador ve todos los locales; una cuenta de local, solo el suyo (otro `branchId` → `403 SIN_PERMISO`; sin `branchId` → su local). Las escrituras respetan la cuenta suspendida (`403 CUENTA_SUSPENDIDA`). Las reglas están en `src/lib/domain/vouchers.ts` con pruebas en `vouchers.test.ts`; conviene que el backend use los mismos casos.

**Estados** (`status`): `pendiente` (enviado, SUNAT aún no responde o no hubo conexión), `aceptado`, `rechazado` (SUNAT lo devolvió con error) y `anulado` (dado de baja). `sunat` trae la última respuesta `{ code, message, at }` (`code` `"0"` = aceptado) o `null` si no hubo respuesta. `attempts` cuenta los envíos a SUNAT, el original incluido. Toda venta (`POST /sales`) nace `pendiente` y pasa a `aceptado` o `rechazado` cuando el proveedor de facturación responde; el front solo lee y reenvía, no recalcula nada.

`GET /vouchers?from=2026-10-01&to=2026-10-27&branchId=principal` → `Voucher[]`. Una fila por boleta o factura, fechas locales (America/Lima) y ambas incluidas, máximo 370 días (`400 DATOS_INVALIDOS`). Sin `branchId`, todos los locales. Del más reciente al más antiguo.

```json
{
  "id": "s-1042", "number": "B001-000123", "type": "boleta", "branchId": "principal",
  "issuedAt": "2026-10-26T10:15:00-05:00", "customerName": "Rosa Huamán", "customerDocId": "40125588",
  "total": 9.6, "taxBase": 8.14, "igv": 1.46,
  "status": "aceptado",
  "sunat": { "code": "0", "message": "La Boleta numero B001-000123, ha sido aceptada", "at": "2026-10-26T10:15:04-05:00" },
  "attempts": 1,
  "hash": "Zk3q0v1m0o7dX1y2cW9sT4pQe8A=",
  "qr": "20609876543|03|B001|000123|1.46|9.60|2026-10-26|1|40125588|",
  "voided": null, "creditedTotal": 0,
  "sale": { "...": "la Sale completa, con items y lotes" }
}
```

- `id` es el mismo de la venta. `creditedTotal` suma las notas de crédito que no fueron rechazadas y `creditNotes` trae todas las notas emitidas sobre el comprobante (de cualquier fecha), la más antigua primero: con eso el front calcula lo que aún se puede devolver.
- `voided` es `null` o `{ at, by, reason, ticket }` (el `ticket` de la comunicación de baja).
- `hash` y `qr` (también en `CreditNote`) son `string | null` y valen `null` mientras el proveedor no acepta el documento (`pendiente` o `rechazado`). `hash` es el `DigestValue` de la firma del XML, en base64. `qr` es el **texto** que el front dibuja como código QR, con el formato de SUNAT: `RUC|tipo|serie|numero|IGV|total|fecha|tipoDocCliente|docCliente|`. `tipo`: `01` factura, `03` boleta, `07` nota de crédito. `serie` y `numero` son las dos partes del número (`B001-000123` → `B001|000123`). `IGV` y `total` con 2 decimales. `fecha` `YYYY-MM-DD` en hora de Lima. Documento del cliente: `6` RUC, `1` DNI y `-|-` si no hay documento. Termina con `|`. El front no recalcula nada: imprime lo que llega. El texto de ejemplo lo arma `buildSunatQr` (`src/lib/domain/sunat-qr.ts`, con pruebas) y conviene que el backend use los mismos casos.

`GET /credit-notes?from=&to=&branchId=` → `CreditNote[]`, mismas reglas de fechas y local.

`POST /vouchers/:id/resend` → `Voucher` actualizado. Solo si está `pendiente` o `rechazado` (`409 ESTADO_INVALIDO` en otro caso). Suma un envío (`attempts`) y deja la nueva respuesta de SUNAT. `POST /credit-notes/:id/resend` hace lo mismo con una nota.

`POST /vouchers/:id/void` con `{ "reason": "Se facturó al cliente equivocado", "returnStock": true }` → `Voucher` con `status: "anulado"` y `voided`. Es la comunicación de baja:

- Solo `aceptado`. `pendiente` y `rechazado` no se anulan (`409 ESTADO_INVALIDO`); tampoco uno que ya tiene notas de crédito.
- Plazo de **7 días calendario** desde el día de emisión, hora de Lima, tanto para boletas como para facturas; pasado ese plazo, `409 PLAZO_VENCIDO` y corresponde una nota de crédito.
- `reason` de 5 a 160 caracteres. Un local desactivado no admite anular ni emitir notas (`409 LOCAL_INACTIVO`).
- `returnStock: true` devuelve la mercadería a los mismos lotes de la venta y la deja en el kardex como `devolucion` (entra). Con `false` el stock no cambia (la mercadería no volvió a la botica).
- Una venta anulada deja de contar en reportes, caja, panel y compras del cliente; el kardex conserva la salida y la devolución.

`POST /vouchers/:id/credit-notes` con `CreditNoteRequest` → `CreditNote` (201). Solo sobre un comprobante `aceptado` (`409 ESTADO_INVALIDO`).

```json
{ "reasonCode": "07", "note": "El cliente devolvió un blíster", "items": [{ "lineIndex": 0, "qty": 1 }], "returnStock": true }
```

| Código (catálogo 09) | Motivo | Qué se indica | Stock |
| --- | --- | --- | --- |
| `01` | Anulación de la operación | nada: se acredita todo | puede volver |
| `06` | Devolución total | nada: se acredita todo | puede volver |
| `07` | Devolución por ítem | `items` (`lineIndex` de `sale.items` y `qty` de la presentación vendida) | puede volver |
| `04` | Descuento global | `amount` | no |
| `09` | Disminución en el valor | `amount` | no |

- `note` (detalle del motivo) de 3 a 160 caracteres. `returnStock` es `true` por defecto y solo cuenta en `01`, `06` y `07`; los motivos de importe nunca mueven stock.
- Los motivos `01` y `06` solo se pueden emitir si no hay otra nota válida sobre la venta. Nunca se acredita más que el total del comprobante ni más cantidad de la vendida (`400 DATOS_INVALIDOS`, con el máximo en el `message`).
- El importe de una línea es `line.total × qty / line.qty`; al acreditar lo que falta de la línea se toma el saldo exacto. Siempre con IGV incluido; `taxBase` e `igv` se calculan sobre el total de la nota.
- Numeración: `BC01-000001` para boletas y `FC01-000001` para facturas (`B`/`F` + `C` + las dos últimas cifras de la serie del local), correlativo propio por serie. Solo se envía a SUNAT una nota sobre un comprobante ya aceptado.
- Las unidades que vuelven al stock regresan a los lotes de la venta en el orden en que salieron y entran al kardex como `devolucion` con la referencia `Nota de crédito BC01-000001`.
- **Dinero.** Una nota de crédito válida (no rechazada ni anulada) resta de la venta neta, con IGV, en el día y el turno en que se **emitió**, no en los de la venta. Las notas parciales restan solo lo acreditado. Con devolución de stock, el costo se revierte al costo del lote de origen para que el margen siga bien; sin devolución, resta venta pero no costo. Aplica a: cierre de caja y efectivo esperado (solo lo pagado en efectivo; Yape y tarjeta se muestran como devoluciones por método), panel, reportes, compras del cliente y velocidad de venta (`GET /sales/velocity`: lo devuelto baja las unidades). Detalle de los campos en Caja, Panel del día, Reportes y Clientes. Un comprobante anulado no admite notas y uno con nota no se anula, así que nunca se resta dos veces.

**Ticket de 80 mm.** La impresión se hace en el front (`@media print`, 80 mm de ancho) para la venta y la nota de crédito; el backend no genera PDF. El código QR y el hash de la representación impresa los entrega el proveedor de facturación en `qr` y `hash` (ver arriba); el ticket los imprime solo cuando llegan, nunca los inventa.

### Auditoría (décima entrega)

Pantalla `Auditoría` (módulo `auditoria`, solo `admin`, incluido desde el Plan Crece). Registra **quién hizo qué y cuándo**. El backend escribe cada entrada en el mismo lugar donde ejecuta la acción (un solo punto, no repartido por cada endpoint) y nunca la edita ni la borra. El mock lo hace con un envoltorio único (`src/lib/api/mock/audit.ts`).

`GET /audit?from=2026-10-01&to=2026-10-27&userId=u2&action=precio_cambiado&entity=producto&page=1&pageSize=25` → `Page<AuditEntry>`

- Solo `admin` (`403 SIN_PERMISO` para un encargado). `from` y `to` son días locales (America/Lima), ambos incluidos, máximo 370 días (`400 DATOS_INVALIDOS`). `userId`, `action` y `entity` son opcionales. Del más reciente al más antiguo. Leer la auditoría no deja registro.

```json
{
  "id": "a412", "at": "2026-10-26T10:15:00-05:00",
  "userId": "u1", "userName": "Carmen Salazar", "role": "admin", "branchId": null,
  "action": "precio_cambiado", "entity": "producto", "entityId": "17", "entityLabel": "Losartán 50 mg",
  "before": { "priceUnit": 0.5, "priceBox": 12 },
  "after": { "priceUnit": 0.6, "priceBox": 15 }
}
```

- `before` / `after`: resumen corto con valores simples (texto, número, sí/no, `null`) o `null` si no aplica (una venta solo trae `after`). Las claves se traducen en el front (`FIELD_LABELS` de `src/lib/domain/audit.ts`); una clave desconocida se muestra tal cual. **Nunca** se guardan DNI, RUC de clientes, nombres de clientes, PIN ni contraseñas: de un cambio de PIN solo queda `pinChanged: true`.
- `userId` es `null` cuando no hay cuenta: un intento de ingreso con un usuario que no existe, o una acción de Digi!HME (`role: null`, `userName: "Digi!HME"`).
- `entity`: `sesion`, `venta`, `comprobante`, `nota_credito`, `producto`, `lote`, `compra`, `traslado`, `caja`, `cuenta`, `local`, `botica`, `reglas`, `plan`, `asistencia`, `trabajador`.
- `action` (el front muestra la etiqueta en español; un código nuevo se muestra tal cual):

| Grupo | `action` |
| --- | --- |
| Acceso | `sesion_iniciada`, `sesion_fallida`, `contrasena_cambiada` |
| Ventas | `venta_registrada`, `comprobante_anulado`, `nota_credito_emitida`, `comprobante_reenviado`, `nota_credito_reenviada` |
| Precios y catálogo | `producto_creado`, `producto_editado`, `precio_cambiado`, `costo_cambiado` |
| Stock | `compra_registrada`, `baja_registrada`, `descuento_lote`, `traslado_enviado`, `traslado_pedido`, `traslado_despachado`, `traslado_recibido`, `traslado_anulado` |
| Caja | `caja_abierta`, `caja_cerrada`, `movimiento_caja` |
| Cuentas | `cuenta_creada`, `cuenta_editada` (incluye cambios de rol, local, estado y PIN) |
| Personal y asistencia | `marca_manual` (entidad `asistencia`; `entityLabel` = nombre del trabajador; `after`: `type`, `at`, `reason`), `trabajador_creado` y `trabajador_editado` (entidad `trabajador`; claves `name`, `role`, `branch`, `start`, `end`, `days` como `1,2,3` con 0 = domingo, `active`; de un cambio de PIN solo queda `pinChanged: true`) |
| Ajustes | `facturacion_configurada` (entidad `facturacion`; `after`: `ruc`, `environment`; nunca la clave SOL ni el certificado), `botica_editada`, `reglas_editadas`, `local_creado`, `local_editado`, `local_desactivado`, `local_activado` |
| Digi!HME | `botica_creada`, `plan_cambiado`, `prueba_extendida`, `cuenta_suspendida`, `cuenta_reactivada` (con el motivo en `after.reason`) y `pago_registrado` (ver "Pagos de la suscripción") |

- La marcación pública del equipo del local (`POST /attendance/clock`) **no** se registra: no hay sesión y cada marca ya es su propio registro. Una edición de trabajador que no cambia nada no deja entrada.
- Solo se registran las acciones que **se completaron**; la excepción es `sesion_fallida`. Una escritura rechazada (por ejemplo `CUENTA_SUSPENDIDA`) no deja entrada.

### Consola interna de Digi!HME (décima entrega)

Pantalla `/consola` para el equipo de Digi!HME (el operador de la plataforma). **No es parte de ninguna botica**: tiene su propio ingreso, su propio token y no envía `X-Botica`. Una sesión de botica no sirve aquí y la del operador no sirve en las rutas de una botica (el backend debe rechazarla con `401 NO_AUTORIZADO`). Ninguna pantalla de la botica enlaza a la consola. Tipos en `src/lib/api/types.ts` (`PlatformSession`, `TenantSummary`, `TenantAction`, `TenantPage`) y contrato en `PlatformClient` (`src/lib/api/contract.ts`). Las reglas de las acciones están en `src/lib/domain/platform.ts`, con pruebas; reutilizan el estado de cuenta de `account.ts`.

`POST /platform/login` con `{ "email": "soporte@digi-hme.pe", "password": "…" }` → `PlatformSession` `{ token, operator: { id, name, email }, expiresAt }`. `401 CREDENCIALES_INVALIDAS` si no coinciden. Las cuentas de operador son distintas de las de las boticas (otra tabla o realm); un correo de dueño de botica no entra aquí.

`POST /platform/logout` → `204`. Invalida el token del operador.

`GET /platform/tenants?q=sol&status=trial&page=1&pageSize=25` → `TenantPage`: una `Page<TenantSummary>` (ver "Paginación en el servidor") más `counts` por estado.

```json
{
  "items": [{
    "code": "botica-huanuco", "name": "Botica Huánuco", "planId": "crece", "planName": "Plan Crece", "maxBranches": 3,
    "status": "active", "renewsAt": "2026-12-01", "createdAt": "2026-07-05T09:00:00-05:00",
    "lastActivityAt": "2026-11-02T08:41:00-05:00", "branches": 2, "users": 3
  }],
  "total": 1, "page": 1, "pageSize": 25,
  "counts": { "trial": 0, "active": 1, "overdue": 0, "suspended": 0 }
}
```

- `q` busca en el nombre y el código sin importar mayúsculas ni tildes. `status` filtra la lista; `counts` cuenta por estado todas las que cumplen `q` (no solo la página ni el `status`), para las tarjetas de arriba. Orden por nombre.
- `status` llega ya calculado (`effectiveStatus`): una prueba pasada de su último día es `overdue`. `lastActivityAt` es la última acción de una persona de la botica (no cuenta los intentos fallidos ni las acciones de Digi!HME), `null` si nunca. `branches` son los locales activos y `users` las cuentas activas.

`POST /platform/tenants` con una `CreateTenantInput` → `201` `CreateTenantResult`: crea una botica en prueba de 14 días con su dueño, para que soporte la deje lista sin pasar por el registro público. Solo el operador (token de operador, sin `X-Botica`).

```json
{ "boticaName": "Botica Aurora", "code": "botica-aurora", "ownerName": "Lucía Paredes", "email": "lucia@aurora.pe", "plan": "inicio", "reason": "Alta pedida por soporte" }
```

```json
{
  "tenant": { "code": "botica-aurora", "name": "Botica Aurora", "planId": "inicio", "planName": "Plan Inicio", "maxBranches": 1, "status": "trial", "trialEndsAt": "2026-12-18", "createdAt": "2026-12-04T09:00:00-05:00", "lastActivityAt": null, "branches": 1, "users": 1 },
  "ownerEmail": "lucia@aurora.pe",
  "temporaryPassword": "Hk7mQ2vXr9Tb"
}
```

- Mismas validaciones del registro (`POST /public/signup`) sin contraseña: nombre de la botica (3 a 40), nombre del dueño (mínimo 3), `code` (`isValidBoticaCode`), `email` (`isValidEmail`), `plan` (`PlanOffer.id`) y `reason` (5 a 200). `400 DATOS_INVALIDOS` con el mensaje en español; `409 CODIGO_EN_USO` y `409 CORREO_EN_USO` deben comprobarse sobre **todas** las boticas.
- El servidor genera la contraseña temporal (`generateTemporaryPassword`, 12 caracteres con mayúsculas, minúsculas y números, sin 0/O/1/l/I) con un generador seguro y la devuelve **una sola vez**: guarda solo su hash, y no la escribas en la auditoría, en registros ni en la respuesta de ningún otro endpoint. Con ella el dueño entra por `POST /auth/owner-login`.
- Crea la botica como el registro público (local "Principal", dueño `admin` sin PIN, primera configuración pendiente). Auditoría en esa botica: `botica_creada` (`userId: null`, `userName: "Digi!HME"`, `entity: "plan"`, `after: { plan, maxBranches, reason }`), nunca la contraseña.
- El dueño puede cambiar la temporal cuando quiera con `POST /auth/change-password` (ver "Sesión"); el cambio es opcional, no se obliga en el primer ingreso.

`PATCH /platform/tenants/:code` con una `TenantAction` → `TenantSummary` actualizado. Todas llevan `reason` (5 a 200 caracteres, `400 DATOS_INVALIDOS`), que el backend guarda en la auditoría de esa botica (entrada con `userId: null`, `userName: "Digi!HME"`, `entity: "plan"` y el motivo en `after.reason`):

| `action` | Cuerpo | Efecto y errores |
| --- | --- | --- |
| `change_plan` | `{ "planId": "cadena", "reason": "…" }` | Cambia el plan, el límite de locales y los módulos (`Account.modules`) al plan nuevo. `400` si el plan no existe; `409 ESTADO_INVALIDO` si ya lo tiene; `409 LIMITE_DEL_PLAN` si tiene más locales activos de los que permite el plan nuevo (debe desactivarlos antes). Auditoría: `plan_cambiado`. |
| `extend_trial` | `{ "days": 7, "reason": "…" }` | Solo una botica en prueba (también si ya venció): suma de 1 a 60 días desde el fin de la prueba, o desde hoy si ya pasó, y vuelve a `trial`. `409 ESTADO_INVALIDO` en otro estado (si está suspendida, reactivarla primero). Auditoría: `prueba_extendida`. |
| `suspend` | `{ "reason": "…" }` | Pasa a `suspended` (solo lectura: toda escritura de la botica responde `403 CUENTA_SUSPENDIDA`). Conserva las fechas. `409 ESTADO_INVALIDO` si ya lo está. Auditoría: `cuenta_suspendida`. |
| `reactivate` | `{ "reason": "…" }` | Solo desde `suspended` (estado ya calculado: también una cuenta guardada como `active` que pasó la gracia de pago; `suspend` sobre ella responde `409 ESTADO_INVALIDO`). `409 PAGO_REQUERIDO` ("Para reactivar esta cuenta registra el pago de la renovación.") si la cuenta tiene `renewsAt` y es anterior a hoy (día de Lima): una renovación vencida solo se resuelve registrando un pago (`POST /platform/tenants/:code/payments`), que además la deja activa. Si no, vuelve a `trial` si tenía fecha de prueba (si ya pasó, se ve como `overdue`) y, si no, a `active` (con `renewsAt` a 30 días si no tenía; el mismo día de `renewsAt` todavía se reactiva). Auditoría: `cuenta_reactivada`. La consola no ofrece "Reactivar" en ese caso (`tenantActions(t, today)`), ofrece "Registrar pago". |

- `404 BOTICA_NO_ENCONTRADA` si el código no existe.
- **Operador de prueba del mock (no existe en producción):** `soporte@digi-hme.pe` · `Consola2026!`. El token vive en `sessionStorage` bajo `bh.platform.session`, aparte de `bh.session` (la botica).

#### Pagos de la suscripción

Hoy el cobro es **manual**: la botica paga por transferencia, Yape o depósito y alguien de Digi!HME registra el pago en la consola. Más adelante una pasarela podrá registrar pagos por su cuenta sin cambiar el contrato: por eso cada pago dice su `source`.

`Payment`:

```json
{
  "id": "p12", "boticaCode": "botica-huanuco", "months": 3, "method": "yape", "amount": 389.4, "reference": "Op. 0045821",
  "paidOn": "2026-12-04", "periodFrom": "2026-12-04", "periodTo": "2027-03-04", "source": "manual",
  "registeredBy": "Soporte Digi!HME", "createdAt": "2026-12-04T10:12:00-05:00"
}
```

- `months`: 1 a 12. `method`: `transferencia`, `yape`, `deposito` u `otro`. `amount`: soles con IGV, `round2`, mayor que 0 (lo que la botica pagó de verdad; el servidor no lo compara con el precio del plan). `reference`: opcional, 0 a 60 caracteres de texto libre (número de operación o una nota); **nunca** números de cuenta ni de tarjeta (`400 DATOS_INVALIDOS` si trae 13 o más dígitos seguidos).
- `paidOn`: día local en que se recibió el dinero. `periodFrom` y `periodTo`: el periodo que cubre; `periodTo` es el `renewsAt` que quedó. `source`: `manual` (registrado por un operador) o `gateway` (pasarela, futuro). `registeredBy`: nombre del operador (solo en la consola; falta en `source: "gateway"`). `boticaCode`: solo en las respuestas de la consola.
- Precio sugerido para el formulario: precio mensual **con IGV** del plan (`PlanOffer.priceMonthly`) × meses, con `round2` (`suggestedAmount`). El operador lo puede cambiar.

`POST /platform/tenants/:code/payments` con una `PaymentInput` → `201` (o `200` si es la repetición de una clave ya usada) `{ "payment": Payment, "tenant": TenantSummary }`: registra un pago y renueva la cuenta. Solo el operador (token de operador, sin `X-Botica`).

```json
{ "months": 3, "method": "yape", "amount": 389.4, "reference": "Op. 0045821", "paidOn": "2026-12-04", "idempotencyKey": "3f6c1a52-8d0e-4c0b-9a57-0b7e1f2d4c11" }
```

- **Idempotencia** (`idempotencyKey`, obligatoria): 8 a 64 caracteres, solo letras, números, `-` y `_` (`400 DATOS_INVALIDOS` si falta o no cumple). El front genera **una clave por cada vez que se abre el diálogo** (por ejemplo con `crypto.randomUUID()`) y la reenvía igual si el operador vuelve a pulsar "Registrar" o la red repite la petición. El servidor guarda la clave por botica: si ya existe un pago con esa clave en esa botica, responde **`200`** con el `payment` y el `tenant` **originales** (el `tenant` con su estado de hoy), sin registrar otro pago, sin renovar otra vez y sin otra entrada de auditoría. Una clave distinta es un pago nuevo (`201`). La misma clave en otra botica es otro pago. El resto del cuerpo de una repetición se ignora. La clave no forma parte de `Payment` ni sale en ninguna respuesta.

- `paidOn` es opcional (por defecto hoy en Lima), no puede ser futuro. Los espacios sobrantes de `reference` se recortan.
- **Renovación** (`renewalAfterPayment` en `src/lib/domain/account.ts`): `periodFrom` es el más tarde entre el `renewsAt` actual y hoy (`today`, Lima, no `paidOn`): pagar antes de tiempo suma desde el `renewsAt` y pagar tarde suma desde hoy. `periodTo = addMonthsLima(periodFrom, months)`: meses de calendario; si el día no existe en el mes de llegada pasa al último día de ese mes (31 de enero + 1 mes = 28 de febrero). La cuenta queda `active` con `renewsAt = periodTo`; si venía de una prueba, se borra `trialEndsAt`. Pagar una cuenta `overdue` o `suspended` la reactiva. Los módulos y el plan no cambian.
- Errores: `400 DATOS_INVALIDOS` con el mensaje en español (por ejemplo "Elige de 1 a 12 meses.", "Elige cómo pagó.", "Escribe un monto mayor que cero.", "La referencia admite hasta 60 caracteres.", "La fecha del pago no puede ser futura.", "No escribas números de cuenta ni de tarjeta: solo el número de operación.", "Falta la clave de la operación (de 8 a 64 caracteres: letras, números, guion y guion bajo)."); `404 BOTICA_NO_ENCONTRADA`.
- Auditoría en esa botica: `pago_registrado` (`userId: null`, `userName: "Digi!HME"`, `entity: "plan"`, `entityLabel` = nombre del plan, `before: { status, renewsAt }`, `after: { status, renewsAt, months, method, amount, reason }`, donde `reason` es la `reference` o vacío). Nunca datos personales de la botica ni de sus clientes, ni números de cuenta o tarjeta.

`GET /platform/tenants/:code/payments?page=1&pageSize=25` → `Page<Payment>` (ver "Paginación en el servidor"): los pagos de esa botica, del más reciente al más antiguo (por `paidOn` y, a igual día, por `createdAt`). Siempre por páginas. `404 BOTICA_NO_ENCONTRADA`. La botica ve los suyos, sin `boticaCode` ni `registeredBy`, en `GET /account/payments`.

`GET /account/payment-info` → `{ "methods": PaymentMethodInfo[] }` con `PaymentMethodInfo = { "label": string, "detail": string }`: cómo paga la botica su plan (por ejemplo `{ "label": "Yape", "detail": "Titular y número" }`). Solo el administrador (`403 SIN_PERMISO` para un encargado, `401` sin sesión) y es una lectura, así que funciona con la cuenta en cualquier estado, también suspendida. Los datos **no viven en el repositorio ni en la base**: el operador los configura en el servidor con la variable de entorno `PLAN_PAYMENT_METHODS` (un arreglo JSON de `{label, detail}`; hasta 6, `label` de hasta 40 caracteres y `detail` de hasta 200). Si no está configurada o es inválida responde `{ "methods": [] }` y el front muestra "Pide a Digi!HME los datos para pagar.". Ajustes > Plan y facturación muestra esta lista ("Cómo pagar"), el historial de `GET /account/payments` ("Mis pagos") y, para una cuenta vencida con `renewsAt`, hasta qué día pagar (`renewsAt` + 7 días, `paymentOverdueMessage` en `account.ts`).

`GET /platform/tenants/:code` → `TenantDetail`: el detalle de solo lectura de una botica para el soporte de Digi!HME (se abre desde el nombre de la botica en la lista). Mismo token de operador, sin `X-Botica`. `404 BOTICA_NO_ENCONTRADA` si el código no existe.

```json
{
  "tenant": { "code": "botica-huanuco", "name": "Botica Huánuco", "planId": "crece", "planName": "Plan Crece", "maxBranches": 3, "status": "active", "renewsAt": "2026-12-01", "createdAt": "2026-07-05T09:00:00-05:00", "lastActivityAt": "2026-11-02T08:41:00-05:00", "branches": 2, "users": 3 },
  "branches": [
    { "id": "principal", "name": "Botica Huánuco Principal", "active": true, "closed": false },
    { "id": "norte", "name": "Local Norte", "active": false, "closed": true }
  ],
  "staff": [
    { "name": "María Quispe", "role": "admin", "active": true, "lastLoginAt": "2026-11-02T08:41:00-05:00" },
    { "name": "Rosa Tello", "role": "encargado", "active": true, "lastLoginAt": null }
  ],
  "activity": { "salesLast30Days": 128, "vouchersLast30Days": { "accepted": 120, "pending": 5, "rejected": 3 }, "lastSaleAt": "2026-11-02T08:30:00-05:00" },
  "history": [
    { "at": "2026-10-20T10:15:00-05:00", "action": "plan_cambiado", "reason": "Abrió un tercer local" }
  ]
}
```

- `branches`: todos los locales; `closed` es lo contrario de `active` (un local desactivado conserva su historial). `staff`: cuentas con su nombre para mostrar, rol (`admin` o `encargado`) y último ingreso (`lastLoginAt`, `null` si nunca).
- `activity`: ventas de los últimos 30 días y cuántos comprobantes de esos 30 días están aceptados, pendientes o rechazados por SUNAT (los anulados no cuentan). `lastSaleAt` es `null` si nunca vendió.
- `history`: acciones de Digi!HME sobre esa botica (`botica_creada`, `plan_cambiado`, `prueba_extendida`, `cuenta_suspendida`, `cuenta_reactivada`, `pago_registrado`), de la más reciente a la más antigua, máximo 20, con el motivo que dio el operador (`reason`).
- **Privacidad:** el detalle nunca incluye DNI, nombres de clientes, PIN, ni las líneas de las ventas. Solo conteos, fechas, plan, nombres de locales y nombres y roles del personal.

`GET /platform/metrics` → `PlatformMetrics`: el resumen de la plataforma para la parte de arriba de la consola, sobre **todas** las boticas. Mismo token de operador, sin `X-Botica`.

```json
{
  "counts": { "trial": 4, "active": 12, "overdue": 2, "suspended": 1 },
  "newTenantsByMonth": [
    { "month": "2026-06", "count": 1 }, { "month": "2026-07", "count": 0 }, { "month": "2026-08", "count": 3 },
    { "month": "2026-09", "count": 2 }, { "month": "2026-10", "count": 4 }, { "month": "2026-11", "count": 1 }
  ],
  "inactive": [{ "code": "farmacia-sol", "name": "Farmacia Sol", "planId": "inicio", "planName": "Plan Inicio", "maxBranches": 1, "status": "active", "renewsAt": "2026-12-01", "createdAt": "2026-08-05T09:00:00-05:00", "lastActivityAt": "2026-10-10T18:20:00-05:00", "branches": 1, "users": 2 }],
  "trialsEndingSoon": [{ "code": "botica-nueva", "name": "Botica Nueva", "planId": "crece", "planName": "Plan Crece", "maxBranches": 3, "status": "trial", "trialEndsAt": "2026-11-05", "createdAt": "2026-10-22T09:00:00-05:00", "lastActivityAt": "2026-11-02T08:41:00-05:00", "branches": 1, "users": 1 }],
  "monthlyRecurringRevenue": { "withIgv": 1547.4, "withoutIgv": 1311.36 }
}
```

- `counts`: boticas por estado (`effectiveStatus`), igual que `TenantPage.counts` pero sobre todas, sin filtros.
- `newTenantsByMonth`: los últimos 6 meses calendario, el actual al final, `"YYYY-MM"` en hora de Lima (America/Lima) según `createdAt`. Los meses sin altas llevan `count: 0`.
- `inactive`: boticas con estado `active` o `trial` cuya última actividad (`lastActivityAt`) fue hace 14 días o más, o que nunca tuvieron (`null`). Máximo 10, la más inactiva primero (las que nunca tuvieron actividad van primero).
- `trialsEndingSoon`: boticas en `trial` cuya prueba termina en los próximos 7 días (hoy incluido) y aún no venció. Máximo 10, la que vence antes primero.
- `monthlyRecurringRevenue`: suma de lo que pagan por mes las boticas con estado `active`, según su plan (precio con IGV 18 %, `round2`); `withoutIgv` es ese total sin el IGV. No cuenta pruebas, vencidas ni suspendidas.
- **Privacidad:** solo conteos, fechas, plan y los mismos campos de `TenantSummary`. Nunca datos personales.

## Próximas entregas

Todos los módulos del front están definidos. Los cambios al contrato se agregan a este documento antes de construir la pantalla.
