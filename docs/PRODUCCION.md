# Salida a producción · lista de pasos

Estado del front: `npm run typecheck` sin errores, `npm test` en verde (648 pruebas) y `npm run build` con `NEXT_PUBLIC_API_MODE=http` compila. Lo que sigue es del backend, del servidor y del negocio.

## 1. Licencia de facturación SUNAT (backend, no este repositorio)

- [ ] **Arquitectura prevista:** la facturación es un servicio aparte, instalado una sola vez con la licencia y encendido siempre. Digi!HME y las demás apps propias lo llaman por HTTP; cada negocio es una empresa con su `api_key`. Sirve de plan solo si la prueba de abajo sale bien; si no, se cambia de plan (otra licencia o proveedor).
- [ ] Confirmar por escrito con el proveedor: una licencia, una instalación, empresas ilimitadas, que migrar de servidor o reconstruir la imagen no pierde la activación, y si valida en línea. La licencia emitida dice "1 instalación". Por audio (guardar los originales) Jorge dijo: licencia por código, no por empresa; empresas y clientes ilimitados.
- [ ] **Prueba de la arquitectura** (en `beta`, antes de pagar el servidor): dos empresas de prueba en la misma instalación, una boleta y una factura de cada una, sin cruce de datos. Reiniciar el contenedor y recrearlo con los volúmenes: la licencia sigue activa (`license:status`). Cortar el internet del servidor: ver si emite o falla. Si algo falla, plan B.
- [ ] Guardar el PDF de la licencia **fuera de los repositorios** (el secreto no se vuelve a mostrar).
- [ ] En el servidor del backend: `LICENSE_KEY` y `LICENSE_SECRET` en el `.env`, luego `php artisan license:activate` una vez y `php artisan license:status`.
- [ ] Docker: montar `storage` y el `.env` como volúmenes persistentes, para que recrear el contenedor no cambie la identidad de la instalación.
- [ ] Una sola instalación de producción. Pruebas y staging, en ambiente `beta` (no pide licencia).

## 2. Backend (`digi-hme-api`)

El código del backend ya está hecho y mergeado: `X-Botica`, ingreso del dueño, `change-password`, `signup` con correo de bienvenida, `/sales/sync`, `/platform/*`, auditoría global, módulos por plan y el adaptador SUNAT. Falta configurarlo:

- [ ] Crear tu operador de la consola con `platform:create-operator` (no corras el `seed` en producción).
- [ ] `SIGNUP_ENABLED=false` en el `.env` para crear las boticas a mano desde la consola (`/consola` → "Crear botica"). Entregas al dueño la contraseña temporal, que se muestra una sola vez.
- [ ] `MAIL_PROVIDER=resend`, `RESEND_API_KEY` y `MAIL_FROM` (sin ellos la API no arranca en producción). Dominio verificado en Resend (SPF y DKIM).
- [ ] `BILLING_SECRET_KEY` de 32 bytes, guardada fuera del repositorio. No hay herramienta para rotarla: cambiarla a mano rompe la facturación.
- [ ] Por cada botica: certificado `.pfx` con contraseña y usuario SOL; para guías, `client_id` y `client_secret` del menú SOL.
- [ ] Variable `PLAN_PAYMENT_METHODS` con los datos de pago (Yape, transferencia). Los pagos se registran a mano desde la consola.

## 3. Servidor

- [ ] VPS con Docker, HTTPS y dominio para el front y para la API (guía: `deploy/DEPLOY.md` del repo `digi-hme-api`).
- [ ] Construir el front con los dos argumentos, sin ellos el build falla a propósito:

```bash
docker build -t digihme-web \
  --build-arg NEXT_PUBLIC_API_MODE=http \
  --build-arg NEXT_PUBLIC_API_URL=https://api.tu-dominio.pe/api .
docker run -d --name digihme-web -p 3000:3000 --restart unless-stopped digihme-web
```

- [ ] Proxy (Caddy o Nginx) con HTTPS hacia el puerto 3000. La PWA y el service worker exigen HTTPS.
- [ ] Respaldos diarios de la base de datos y prueba de restauración.
- [ ] CORS del backend con el dominio del front.
- [ ] Sentry: crear el proyecto y conectar el SDK (siempre vía `src/lib/monitoring.ts`).

## 4. Pruebas en real antes de vender

- [ ] Instalar la PWA en un celular y en una PC, vender sin internet y comprobar que la cola se sincroniza.
- [ ] Imprimir el ticket de 80 mm en la ticketera real.
- [ ] Una boleta y una factura de punta a punta contra SUNAT (primero en beta, luego en producción).
- [ ] Un registro completo desde `/registro`, un pago manual desde `/consola` y la renovación de la cuenta.
- [ ] Probar con 2 boticas a la vez: que no se vean los datos entre sí.

## 5. Negocio y legal (no es código)

- [ ] Precios de los planes y cómo se cobra.
- [ ] Términos de servicio y política de privacidad (Ley 29733); consentimiento para contactar clientes ya está en el sistema.
- [ ] Quién da soporte y en qué horario.
- [ ] Contrato o aceptación por botica.
