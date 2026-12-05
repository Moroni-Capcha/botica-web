# Pruebas manuales · guía para hacerlas tú mismo

Marca cada casilla al terminar. Si algo falla, anota: qué hiciste, qué esperabas y qué pasó (con captura). Las partes A y B se hacen hoy, sin backend ni licencia. Las C a F necesitan el servidor real.

## 0. Preparación

```bash
npm install
npm run dev        # http://localhost:3000 (modo de prueba, datos en el navegador)
```

- Si el puerto 3000 ya está ocupado por otro programa y ves "File not found", usa `npx next dev -p 3100 -H 127.0.0.1` y abre `http://127.0.0.1:3100`.
- Usa Chrome. Para empezar de cero: F12 → Application → Local Storage → borra las claves que empiezan con `bh.` y recarga.
- Código de botica de prueba: `botica-huanuco`.

**Accesos de prueba (solo modo de prueba)**

| Quién | Dónde | Dato |
| --- | --- | --- |
| Administrador | `/login` → PIN | `1234` |
| Encargado principal | `/login` → PIN | `1111` |
| Encargado sucursal | `/login` → PIN | `2222` |
| Marcación de asistencia | pantalla de ingreso | `4101` a `4104` y `4201` a `4203` |
| Operador de la consola | `/consola` | `soporte@digi-hme.pe` · `Consola2026!` |

**Cerrar o abrir el registro público en modo de prueba:** en la consola del navegador (F12 → Console) escribe `localStorage.setItem('bh.mock.signup','closed')` y recarga. Para abrirlo: `localStorage.removeItem('bh.mock.signup')`.

---

## A. Pruebas en el navegador, modo de prueba (hoy)

### A1. Ingreso y roles
- [ ] Entra con PIN `1234` (administrador): ves todos los locales y todo el menú.
- [ ] Sal y entra con `1111`: solo operas en tu local; no ves otros locales.
- [ ] PIN incorrecto: mensaje claro en español, sin cerrar la pantalla.
- [ ] Cierra sesión y vuelve a entrar.

### A2. Vender (POS)
- [ ] Busca un producto, agrégalo y cobra en efectivo. Debe bajar el stock.
- [ ] Vende una cantidad mayor al stock de un lote: debe salir por **FEFO** (primero el lote que vence antes) y repartirse entre lotes.
- [ ] Boleta a un cliente con DNI de 8 dígitos. Venta de **S/ 700 o más**: pide DNI obligatorio.
- [ ] Factura: acepta solo RUC de 11 dígitos que empiece en 10 o 20; con otro número, lo rechaza.
- [ ] Producto con receta: pide los datos de la receta y queda en el libro de recetas.
- [ ] Revisa en `/inventario` y en el kardex que el movimiento quedó registrado. El stock nunca se edita a mano.

### A3. Caja
- [ ] Abre caja con monto inicial, haz 2 ventas y un gasto, cierra caja: el esperado debe coincidir con lo vendido.
- [ ] Con la caja cerrada no deja cobrar ("Caja cerrada").

### A4. Inventario, vencimientos y traslados
- [ ] Crea un producto con un lote y fecha de vencimiento cercana: aparece en `/vencimientos` con su semáforo.
- [ ] Pide un traslado de un local a otro y recíbelo: baja en el origen, sube en el destino, queda en el kardex.
- [ ] Haz una compra con costo sin IGV: el margen se calcula sobre el precio sin IGV.

### A5. Comprobantes
- [ ] En `/comprobantes` mira el estado de una venta, el reenvío, la baja y la nota de crédito.
- [ ] Abre el ticket de 80 mm en pantalla (la impresión real es la prueba D).

### A6. Reportes, asistencia y auditoría
- [ ] `/reportes`: filtra por local y descarga el Excel; ábrelo y revisa que los totales coincidan con la pantalla.
- [ ] `/asistencia`: marca con un PIN de marcación (`4101`) y revisa tardanza y horas.
- [ ] `/auditoria`: aparecen los cambios importantes, sin DNI, nombres de clientes ni PIN.

### A7. Ajustes y plan
- [ ] En `/ajustes` cambia el nombre y los colores de la botica: se reflejan en toda la interfaz.
- [ ] Revisa el plan, los pagos y cómo pagar.

### A8. Consola de Digi!HME (tu flujo manual)
- [ ] `/consola`: entra con el operador de prueba.
- [ ] **Crear botica:** completa el formulario. Debe mostrarte el correo del dueño y una contraseña temporal **una sola vez**. Al cerrar la ventana ya no se puede ver.
- [ ] **Registrar pago:** abre el detalle de la botica nueva → "Registrar pago". Debe sugerir el monto del plan; al guardar, la cuenta pasa a **Activa** y se ve la fecha de renovación y el pago en el historial.
- [ ] Suspende la botica: sus usuarios quedan en **solo lectura** (no pueden cobrar ni editar).
- [ ] "Extender prueba" y cambio de plan funcionan y piden un motivo.
- [ ] La consola no tiene ningún enlace desde las pantallas de la botica.

### A9. Registro cerrado y abierto
- [ ] Con el registro abierto, en `/login` ves "Crear mi botica" y `/registro` muestra el formulario en 3 pasos.
- [ ] Con el registro cerrado (ver sección 0): el enlace desaparece y `/registro` dice "Por ahora las boticas se crean con ayuda de nuestro equipo".

### A10. Celular y modo oscuro
- [ ] Abre la app desde el celular (misma red, `http://IP-DE-TU-PC:3000`) o reduce la ventana a 390 px: el menú de abajo, el POS y las tablas se usan bien con una mano.
- [ ] Alterna claro y oscuro en la consola y en la botica: todo se lee.

---

## B. PWA y venta sin internet (en el navegador, hoy)

Para instalarla necesitas HTTPS o `localhost`.

- [ ] Chrome → icono de instalar en la barra de direcciones (o menú → "Instalar Digi!HME"). Se abre como app.
- [ ] Con la app abierta, F12 → Network → **Offline**. Haz 2 ventas: deben aceptarse y mostrar que están **pendientes de enviar**.
- [ ] Vuelve a **Online**: las ventas se envían solas, sin duplicarse (cada una lleva su `clientSaleId`).
- [ ] Recarga la página estando Offline: la app abre igual (service worker).

---

## C. Con el backend real (cuando esté el servidor)

Cambia a `NEXT_PUBLIC_API_MODE=http` y `NEXT_PUBLIC_API_URL=https://api.tu-dominio.pe/api`.

- [ ] Ingreso del dueño con correo y contraseña (y cambio de contraseña desde Ajustes).
- [ ] Con `SIGNUP_ENABLED=false`: `POST /public/signup` responde `403 REGISTRO_CERRADO` y el front oculta el registro.
- [ ] Crear botica desde `/consola` contra el backend real: llega la contraseña temporal y el dueño puede entrar.
- [ ] Correo de bienvenida (con `SIGNUP_ENABLED=true` y Resend configurado): llega a la bandeja y **no** trae la contraseña.
- [ ] **Dos boticas a la vez** (ventanas de incógnito distintas): ninguna ve datos de la otra (ventas, clientes, stock, auditoría).
- [ ] Un plan "Inicio" no puede abrir módulos que no incluye (da `SIN_PERMISO`).
- [ ] Reinicia el contenedor del backend: los datos siguen y la sesión se mantiene.

## D. Ticketera de 80 mm

- [ ] Imprime un ticket desde el POS: ancho correcto, sin cortes, con la fecha en hora de Lima.
- [ ] Imprime una venta con muchos ítems y otra con descuento.
- [ ] Con el QR y el hash de SUNAT (cuando el envío real esté activo) se ven y se escanean.

## E. SUNAT (primero en beta, luego producción)

Primero con `environment: beta` (no pide licencia).

- [ ] Registra la facturación de la botica en Ajustes (RUC, `.pfx` con contraseña, usuario SOL).
- [ ] Emite una **boleta** y una **factura**: estado "Aceptado por SUNAT".
- [ ] Reenvía un comprobante rechazado, da de baja uno y emite una nota de crédito.
- [ ] Recién después: licencia activada (`license:activate`, `license:status`) y repetir una boleta y una factura en **producción** con montos mínimos.

## F. Seguridad y despliegue (antes de vender)

- [ ] El PDF de la licencia y los `.env` **no** están dentro de ningún repositorio.
- [ ] HTTPS activo en el front y en la API; la PWA se instala en el celular.
- [ ] Respaldo de la base de datos y **prueba de restauración** en otra base.
- [ ] En la consola del navegador (F12) no hay errores rojos al navegar por todos los módulos.
- [ ] Ningún correo, DNI ni PIN aparece en la auditoría ni en los logs.

---

## Cómo reportar un problema

Anota estas 4 cosas: **pantalla y rol** (por ejemplo, POS con PIN 1111), **pasos exactos**, **lo que esperabas** y **lo que pasó** (captura, y el error de la consola F12 si lo hay). Con eso lo reproduzco y lo corrijo.
