# Pasar una instalación dedicada al pool (B42)

Se conservan ids, historial, pagos, recibos, contraseñas, aceptaciones legales y los **QR ya entregados**. Todos deben ingresar de nuevo. La academia queda sin servicio entre los pasos 2 y 6: hacerlo fuera de sus horarios y avisarle antes.

Los secretos se escriben con `read -rs VARIABLE && export VARIABLE` (no quedan en el historial) y la terminal se cierra al terminar.

## Antes
- La dedicada y el pool deben tener **la misma versión** (mismas migraciones): actualizar primero su rama `academia/<id>` con `main`. Si no coinciden, la importación se niega (`SCHEMA`).
- El subdominio tiene 3 a 40 caracteres y no está en uso en el pool.
- En los celulares del personal, el escáner no debe tener asistencias sin enviar.

## 1. Ensayo en la PC (no toca nada real)
Restaurar el último respaldo de la dedicada en el Postgres local (`railway.md` §7), correr `deploy-db.mjs` contra él y:
```bash
cd packages/database && pnpm build
DIRECT_URL=postgresql://…@localhost:5435/<copia> node scripts/rehearse-move.mjs
```
Debe terminar en `rehearse-move: OK`. Borrar esa copia local al final: son datos reales de menores.

## 2. Detener la dedicada
Ejecutar `db-backup` una última vez. Luego, en su proyecto de Railway, quitar el despliegue activo (*Deployments → Remove*) de los cuatro `cron-*`, `web` y `api`, en ese orden; Postgres, Redis y los buckets siguen. (`trial-power.mjs off` solo sirve para pruebas no pagadas.)

## 3. Exportar (archivo cifrado)
Abrir un *TCP Proxy* temporal en el Postgres de la dedicada y otro en el del pool.
```bash
node scripts/academy.mjs keygen          # guardar la clave en el gestor de contraseñas
read -rs ACADEMY_FILE_KEY && export ACADEMY_FILE_KEY
read -rs DIRECT_URL && export DIRECT_URL                         # dedicada
read -rs QR_SIGNING_PRIVATE_KEY && export QR_SIGNING_PRIVATE_KEY # dedicada: sus QR siguen valiendo
node scripts/academy.mjs export --slug <id> --file ~/mover/<id>.enc   # "qrPublicKey": "included"
node scripts/academy.mjs verify --file ~/mover/<id>.enc
unset QR_SIGNING_PRIVATE_KEY
```

## 4. Importar en el pool
```bash
read -rs DIRECT_URL && export DIRECT_URL                         # pool
node scripts/academy.mjs import --file ~/mover/<id>.enc --slug <id> --name "<su nombre comercial exacto>"
```
`--name` debe ser igual al nombre que ya usaba (`BRAND.name`): con otro, todos deben aceptar otra vez los documentos. Compara cada tabla antes de confirmar; si algo no coincide, no queda nada.

## 5. Fotos
Con la imagen `docker/ops` (o `rclone` en la PC). `ACADEMY_ID` es el `academyId` que imprimió la importación; `SRC_S3_*` es el bucket de la dedicada y `DST_S3_*` el del pool (`ENDPOINT`, `BUCKET`, `REGION`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`).
```bash
docker/ops/ops.sh photos-copy     # solo copia; se puede repetir
```
Termina en `photos: OK, N object(s) copied and compared`. `N` debe parecerse a la cantidad de alumnos con foto: 0 solo es correcto si no hay ninguna.

## 6. Dirección
Quitar el dominio `<id>.acadexy.app` del proyecto de la dedicada y borrar en Cloudflare su CNAME y su TXT: lo atiende el comodín. Luego `node scripts/deploy/check-pool.mjs verify --academy <id>`.

## 7. Panel
Ficha de la instalación → "Pool compartido" → **Vincular al pool**. El Panel se niega si el plan o la fecha pagada del pool no son los que él tiene registrados. Desde ahí el pool sigue al Panel.

## 8. Comprobar con la academia
Ingreso del administrador, una foto, un QR **antiguo** escaneado, "Mi plan", un pago de prueba anulado.

## 9. Cerrar
- Quitar los dos *TCP Proxy*.
- Conservar la dedicada apagada 7 días; luego borrar su proyecto de Railway y su rama.
- Borrar `~/mover/<id>.enc` y su clave.

## Volver atrás (antes del paso 9)
`academy.mjs mark-deleting`, esperar 1 minuto, `academy.mjs delete --file ~/mover/<id>.enc` (si ya hubo cambios en el pool: exportar otra vez y revisar qué se perdería), `CONFIRM=<ACADEMY_ID> docker/ops/ops.sh photos-purge`, reponer el dominio y su CNAME y encender la dedicada (`scripts/deploy/trial-power.mjs on <id>`).
