# PB14 · API de aprovisionamiento — repo `academia-qr-mt`

**Alcance (ADR-0001 §6, fase 7).** El Panel Acadexy crea, configura, suspende, exporta y borra academias de un *pool*. Contrato **`acadexy.provisioning/1`** (`packages/shared/src/provisioning.ts`, copia fija en `@acp/contracts` 1.6.0). Solo existe en un pool: una instalación dedicada no cambia.

## Quién puede llamar
- Solo el Panel, por `https://app.<base>/api/v1/provisioning/*` (`proxy.ts` no deja pasar estas rutas por el subdominio de una academia).
- Cada petición lleva una firma **Ed25519** sobre: versión, origen del pool, método, ruta con consulta, hora, *nonce* y SHA-256 del cuerpo. Ventana ±300 s; cada *nonce* vale una vez (Redis). **Sin Redis no se acepta nada (503).** Todo rechazo es el mismo 401.
- El pool guarda solo la clave **pública** (`PROVISIONING_PUBLIC_KEY`): quien lea sus variables no puede dar órdenes. Sin ella las rutas responden 503.

## Rutas (`/provisioning/academies`)
| Ruta | Qué hace |
|---|---|
| `GET /` · `GET /:id` | Academias con marca, plan, uso y `signupId` |
| `POST /` | Crea academia y administrador; el enlace para elegir contraseña va por correo. Repetible: el mismo `academyId` o `signupId` devuelve la ya creada |
| `PUT /:id/state` · `PUT /:id/brand` | Estado, plan, tope, vencimiento, complementos, correos · marca |
| `PUT` / `DELETE /:id/logo` | Imagen en crudo (PNG, JPG o WebP, ≤ 500 KB; se revisa el contenido, no el nombre) |
| `POST /:id/access-link` | Otro enlace de acceso a su administrador |
| `GET /:id/export?redact=1` | Copia `.ndjson.gz`; con `redact` va sin contraseñas, para entregarla a la academia |
| `POST` / `DELETE /:id/deletion` | Cierra la academia (DELETING) · lo cancela |
| `POST /:id/purge` | Borra filas y archivos. Solo si está en DELETING, con el subdominio escrito y, si hay copia, con los mismos totales y huellas por tabla |

Cada cambio limpia la caché del plan y del subdominio: se ve al instante en la API y en ≤ 60 s en la web.

## Base
- Migración `20261220000000_pb14_provisioning`: `academies.signup_id` (único) y funciones `alq_provision_*` (SECURITY DEFINER). `alq_app` **sigue sin permiso de escritura** sobre `academies`; el borrado trabaja con la academia fijada en la transacción y bajo RLS.
- Complementos `whatsappApi` y `paymentGateway`: solo se guardan; su función llega en PB15.

## Configuración
| Dónde | Variable | Valor |
|---|---|---|
| API (pool) | `PROVISIONING_PUBLIC_KEY` | la imprime `pnpm --filter @acp/api pool:keygen` en el repo del Panel |

**Probarlo en la PC:** API con `TENANCY_MODE=pool`, `APP_URL=http://localhost:3000` y la clave; web con `NEXT_PUBLIC_POOL_BASE_HOST=localhost:3000`; Panel con `POOL_API_URL=http://app.localhost:3000`. Si `app.localhost` no resuelve en WSL, agregar `127.0.0.1 app.localhost` a `/etc/hosts`.

## Límites
- La copia no incluye las fotos de los alumnos ni el logo: se borran con la academia.
- Cambiar el nombre de la academia hace que sus usuarios acepten otra vez los documentos legales (el Panel lo avisa).
- **B42:** `RESERVED_SUBDOMAINS` es más larga aquí que en `academia-qr` y el contrato del Panel; un subdominio reservado solo aquí responde "ocupado". Unificar al unir con `main`.
