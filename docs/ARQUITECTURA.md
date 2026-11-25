# Arquitectura — Sistema de Asistencia QR · Academia Demo

> Versión 2.41 · 24-nov-2026 · Documento vivo: se actualiza al cerrar cada tarea B/F.
> Esquema de BD: `packages/database/prisma/schema.prisma` · Reglas para agentes: `AGENTS.md`
>
> **Cambios v2.41 (F26):** **guías de las fichas**: ficha del alumno (datos, foto, apoderados, matrículas, cuotas y pagos, recuperaciones y uniforme, asistencias, cuenta del portal, QR), ficha del apoderado (contacto, hijos, autorizaciones, cuenta) y ficha del grupo (acciones, horario semanal, alumnos matriculados) · una guía por tipo de ficha, ofrecida la primera vez que se abre cualquier ficha de ese tipo (en la práctica, la del primer registro creado) y nunca más sola (queda en el botón "?") · tres claves nuevas en `ONBOARDING_TOURS` (`admin.student-record`, `admin.guardian-record`, `admin.group-record`); la API las acepta sin cambios, sin migración ni dependencias · arreglo para todas las guías: una sección bajo la barra superior fija se centra antes de resaltarla. Decisión 49. Detalle: `docs/modules/f26-record-guides.md`.
>
> **Cambios v2.40 (F25):** **onboarding dentro de la aplicación (pantallas)** con Driver.js 1.14 (resaltado, posición, teclado) y GSAP 3.15 + `@gsap/react` (animaciones; respetan "reducir movimiento") · bienvenida por rol en el primer ingreso ("Empezar recorrido", "Ahora no", "No volver a mostrar las guías") · una sugerencia discreta por pantalla con guía no vista · guías de 3 a 9 pasos para cada pantalla del personal (panel, locales, usuarios, planes, grupos, alumnos, apoderados, carga masiva, escáner, asistencias, pagos, reportes, Mi plan) y del portal (inicio, código QR, perfil), en el orden de uso · botón de ayuda "?" en la barra superior · tarjeta "Primeros pasos" en el panel y en el portal (se marca sola con los datos de B23) · los pasos apuntan a atributos `data-tour` · nunca con el plan suspendido, con el diálogo legal abierto ni sin conexión. Decisión 48. Detalle: `docs/modules/f25-onboarding-screens.md`.
>
> **Cambios v2.39 (B23):** **onboarding dentro de la aplicación (backend)**: catálogo único de guías en `@alq/shared` (`ONBOARDING_TOURS` con versión y roles; `ONBOARDING_CHECKLISTS` por rol en el orden de uso del sistema) · tabla `user_onboarding` (una fila por usuario y guía, estado PENDING/COMPLETED/DISMISSED, último paso; RLS, CHECKs; sin datos personales, sin auditoría, nunca se borra) · `GET /onboarding/me`, `PUT /onboarding/tours/:key`, `POST /onboarding/reset`, `POST /onboarding/dismiss-all`, todos `@SelfService` (cada usuario solo su avance; también el admin general y las familias) · "Primeros pasos" se marca con datos reales del alcance del usuario (consultas `exists`, solo sí/no). Pantallas en F25. Decisión 47. Detalle: `docs/modules/b23-onboarding.md`.
>
> **Cambios v2.38 (B22):** el plan sin límite se llama **Ilimitado** (antes Multisede) en "Mi plan", avisos, solicitudes de mejora y la tabla de planes de los términos. El código interno sigue siendo `MULTISITE` (licencias firmadas, base de datos, `issue-license.mjs`): sin migración ni licencias nuevas. La plantilla de los términos no cambia (toma el nombre del catálogo), pero su texto llenado sí: una instalación que ya aceptó verá otra vez el diálogo de documentos pendientes y su admin debe aceptar. Decisión 46. Detalle: `docs/modules/b22-plan-rename.md`.
>
> **Cambios v2.37 (B21):** **correo por academia** con una sola cuenta de Mailtrap de GafdaTec y un solo subdominio de envío verificado para todas las instalaciones (p. ej. `notificaciones.<dominio>`): cada instalación pone en `MAIL_FROM` el nombre de la academia y una dirección propia en ese subdominio (`Academia X <academia-x@notificaciones.<dominio>>`, la parte local es su `INSTANCE_ID`) y en `MAIL_REPLY_TO` el correo real de la academia (puede ser Gmail) · **pie de los correos**: con `MAIL_REPLY_TO` invita a responder ("le llegará a la academia"); sin ella sigue "no respondas" (`ReplyContext` en `@alq/email`, `canReply` en `renderEmail`) · guía de Railway: variables, DNS (el subdominio se verifica una sola vez, una academia nueva no toca DNS de correo) y §8 corregido a **cuatro** cron (no existe `cron-email`). Sin cambios de base de datos ni dependencias. Decisión 45. Detalle: `docs/modules/b21-mail-sender.md`.
>
> **Cambios v2.36 (F24):** dos pendientes de producto, sin cambios de base de datos ni dependencias · **lector USB al abrir el escáner**: mientras se guarda la copia sin conexión la página puede tardar en atender las teclas; una pausa de hasta 1 s (máx. 3 por lectura) dentro de un texto que empieza como código de la academia (`ALQR1`, también con Bloq Mayús) ya no corta la lectura; una persona escribiendo sigue sin contar como lectura y un código nuevo nunca se pega a uno cortado · **"Datos por anonimizar"** (`/admin/datos-por-anonimizar`, admin del sistema y admin general, solo lectura): `GET /retention/upcoming` lista, en el orden del trabajo diario (B19), los alumnos que se anonimizarán (avisados o por avisar en la próxima revisión), con local, DNI enmascarado, fecha de baja, fecha de aviso, **día de la anonimización** (lo que ocurra después: 2 años desde la baja o 30 días desde el aviso) y sus apoderados (si se anonimizan con él o se conservan por otros hijos); respeta el selector de local · el aviso de B19 (notificación y correo) enlaza a esta pantalla · recurso de permisos `retention`. Decisión 44. Detalle: `docs/modules/f24-reader-retention-list.md`.
>
> **Cambios v2.35 (B20):** **limpieza antes del despliegue** (sin cambios de base de datos, dependencias ni pantallas) · **rotación de `CRON_SECRET` sin cortes**: variable opcional `CRON_SECRET_PREVIOUS` en `api`; mientras existe, todos los `POST /cron/*` aceptan el valor anterior y el nuevo (siempre se comparan ambos en tiempo constante) y cada uso del anterior deja un warn con el nombre del cron, nunca el secreto; debe tener 32+ caracteres, ser distinta de `CRON_SECRET` y no se acepta sin ella · procedimiento en `docs/deploy/railway.md` §8 (auditoría B19-A, MEDIO) · **errores de Redis en la caché `sub:state`**: ya no se tragan en silencio; un warn como máximo por minuto y por operación (leer, guardar, borrar), con la clase y el código del error y cuántos se omitieron, sin el mensaje ni los datos (`ThrottledWarn`, auditoría B17-A MEDIO-02) · **tests**: `b17-license.e2e-spec.ts` es idempotente (dirección nueva en cada corrida) y la ficha del alumno ya no deja un TypeError en stderr (el test respondía el alumno a todas las rutas). Decisión 43. Detalle: `docs/modules/b20-pre-deploy-cleanup.md`.
>
> **Cambios v2.34 (B19):** **conservación de datos personales** (Ley 29733, decisión 42) · los alumnos que dejaron la academia se **anonimizan 2 años después de su primera baja** (retiro, o eliminación sin retiro; reactivar anula la cuenta): nombres, documento (`OTHER` + `X…`), fecha de nacimiento (queda el 1 de enero del mismo año), foto (se borra del bucket), notas, cuenta del portal y QR (nueva versión); asistencias y pagos se conservan sin datos personales · **aviso 30 días antes** al admin del sistema (notificación + correo `RETENTION_NOTICE`, solo conteos); nadie se anonimiza sin un aviso de al menos 30 días · **apoderados** con su último hijo · **pagos**: guardan nombre del alumno y del apoderado principal (con DNI) 5 años desde el pago (`payer_snapshot`) · **auditoría**: única excepción al trigger de solo inserción, para redactar snapshots (marcador o valores "Anonimizado") · `POST /cron/purge` (`?dryRun=1`), servicio Railway `cron-purge` 04:10 Lima · columnas `students.left_at` (trigger), `purge_notice_at`, `anonymized_at`, `guardians.anonymized_at`, `payments.payer_snapshot`/`payer_cleared_at`; enums `ANONYMIZE`, `RETENTION_NOTICE`; error `PERSON_ANONYMIZED` · migración `20261123000000_b19_retention`. Detalle: `docs/modules/b19-retention.md`.
>
> **Cambios v2.33 (F23):** **pantallas legales** (solo web; sin cambios de API, base de datos ni dependencias) · **páginas públicas** `/legal/terminos` y `/legal/privacidad` (sin sesión, imprimibles): versión vigente con "Qué cambió en esta versión", cualquier versión publicada con `?version=1.0` (marcada como anterior o próxima), lista de versiones y aviso cuando ya se publicó una próxima; la política de privacidad dice que aún no está publicada mientras la academia no completa sus datos · **diálogo obligatorio del admin del sistema** al ingresar mientras haya documentos pendientes (`legalPending`): primera aceptación (licencia cargada por Gafda con `LICENSE_TOKEN`), versión nueva ("cambió de la 1.0 a la 1.1" + qué cambió) o datos nuevos de la academia; no se cierra con Escape, clic afuera ni la X; "Revisar después" lo oculta hasta el siguiente ingreso (solo en memoria) y muestra el plazo; sin datos de facturación lleva a "Mi plan" · **enlaces** a términos y privacidad en el ingreso (y las demás pantallas de cuenta) y en el pie del portal; el encargo de tratamiento nunca se enlaza. Decisión 41. Detalle: `docs/modules/f23-legal-screens.md`.
>
> **Cambios v2.32 (B18):** **documentos legales versionados** (backend; pantallas en F23) · historial de versiones por documento en `packages/shared/src/legal/versions.ts` (`LEGAL_VERSIONS`): una redacción nueva es una **versión nueva** con fecha de vigencia y lista de cambios; las versiones publicadas quedan **congeladas por pruebas** (hash por versión) · rige la versión más nueva cuya fecha llegó (una fecha futura la publica por adelantado como "próxima") · tabla `legal_publications` (RLS): cuándo esta instalación mostró cada versión por primera vez; **los 14 días para aceptar cuentan desde esa fecha si es posterior a la de vigencia** (nunca menos días por desplegar tarde) · rutas públicas `GET /legal`, `GET /legal/:doc/versions`, `GET /legal/:doc/versions/:version` (el encargo de tratamiento sigue sin ser público) · la vista previa indica los cambios y la última versión aceptada · **nueva versión de la política de privacidad → un correo por apoderado** (`LEGAL_PRIVACY_UPDATE`, una sola vez por versión, desde `/cron/reminders`) · todos los correos a familias enlazan la política de privacidad (`/legal/privacidad`, página en F23). Decisión 40.
>
> **Cambios v2.31 (F22):** **pantallas de suscripción** (web; sin cambios de base de datos ni dependencias; un ajuste de API por la auditoría F22-A: el admin general ve el DNI/RUC del dueño enmascarado y la vista previa de los documentos es solo del admin del sistema) · nueva entrada **"Mi plan"** (`/admin/mi-plan`, todo el personal): plan, estado, fecha de pago, **alumnos usados con barra** y aviso al 90 % / 100 %; el admin del sistema y el general ven además el catálogo **con precios con IGV** (S/ 93.22 = S/ 79.00 + IGV), el código de la instalación, el historial de licencias con **marcador verde / ámbar / rojo** y los **datos de facturación y contrato**; cada plan **superior** al actual tiene su propio **"Mejorar a …" por WhatsApp y por correo** (solo admin del sistema; bajar de plan se pide al renovar); solo el admin del sistema **activa la licencia** (texto pegado + los tres documentos ya llenados, cada uno con "He leído y acepta", en una sola petición con el SHA-256 de lo mostrado), edita los datos (RUC módulo 11, dígito del DNI, representante de empresa) y **acepta documentos pendientes** sin licencia nueva · **pantalla "Servicio suspendido"** en lugar de cualquier otra pantalla del personal (solo "Mi plan" queda abierta; un 402 de cualquier petición vuelve a leer el estado) · **una línea de aviso** arriba de la pantalla: gracia y plan lleno para el personal, prueba, vencimiento cercano, documentos y 90 % solo para el admin del sistema · mensajes en español para los 11 códigos de B17. Decisión 39. Detalle: `docs/modules/f22-subscription-screens.md`.
>
> **Cambios v2.30 (B17):** **planes y suscripción** (solo backend; pantallas en F22) · licencia `ALQL1` firmada con Ed25519 por GafdaTec (`scripts/license/keygen.mjs`, `issue-license.mjs`; clave privada fuera del repositorio), activada en `POST /subscription/license` junto con la aceptación de los documentos o con `LICENSE_TOKEN` al arrancar; anti-retroceso, misma instalación (`INSTANCE_ID`) y mismo documento de quien paga · estados Prueba (7 días desde el despliegue) / Activa / Gracia / Suspendida calculados con la fecha de Lima; **`SubscriptionGuard`** (después de `AuthGuard`): personal suspendido → 402 `SUBSCRIPTION_SUSPENDED` salvo "Mi plan", su perfil y las rutas públicas; familias nunca · **límite de alumnos** (ACTIVE + SUSPENDED no eliminados) en alta, restauración, reactivación y carga masiva (toda la carga se rechaza; la vista previa muestra cupos), con candado `pg_advisory_xact_lock(hashtext('plan-limit'))` · avisos al admin del sistema desde `/cron/reminders` · **datos legales de la academia** (`academy_profile`: persona con DNI/CE, persona con RUC 10, empresa con RUC 20 + representante; RUC módulo 11 y dígito del DNI) y **documentos legales automáticos** (términos, encargo de tratamiento, privacidad) llenados con esos datos; copia exacta, SHA-256, datos y usuario en `legal_acceptances` (solo inserción) y constancia por correo `LEGAL_ACCEPTANCE` a la academia y a Gafda · el encargo de tratamiento no es público (lleva el DNI del dueño) · tablas `subscription_licenses`, `subscription_state`, `academy_profile`, `legal_acceptances` (RLS) · variables `INSTANCE_ID` y `LICENSE_PUBLIC_KEY` obligatorias en producción · datos de Gafda en `LEGAL_PARAMS` (domicilio en Huancayo, jueces de Huancayo, precios **sin IGV**; ver `docs/modules/b17-subscription.md`). Decisiones 33–38.

> **Cambios v2.29 (F21):** **escáner con respuesta a la vista** (solo web, sin cambios de API ni de base de datos) · tras cada lectura, **respuesta grande sobre la cámara** (verde registrado, ámbar tardanza, azul ya registrado, rojo no registrado) con **sonido propio** y vibración; la cámara se pausa mientras se ve · **cuota vencida y rechazos esperan "Entendido"**; lo correcto se cierra solo · contador "N registrados" sobre la cámara · la cámara abre con **"Empezar a escanear"** (ese toque activa el sonido) y mantiene la pantalla encendida; en celulares ocupa 42 % del alto · **mismo QR en 30 s**: un solo aviso local "Ya leído hace N s", sin petición · **lectores USB/Bluetooth en modo teclado**: ráfaga rápida + Enter = lectura, mismo camino que la cámara (verificación local, cola sin conexión), mensajes por idioma de teclado y Bloq Mayús · tokens `success-solid` / `warning-solid` / `info-solid` · e2e `reader.spec.ts`. Decisión 32.
>
> **Cambios v2.28 (F20):** **pulido de los diálogos** (solo web, sin cambios de API ni de base de datos) · `components/ui/form-section.tsx`: **un solo estilo de título de sección** (`FormSection` = `fieldset` + `legend` en mayúsculas pequeñas con ícono; `panel` = tarjeta suave para la segunda columna; `level="sub"` para subgrupos; `SectionTitle` para los diálogos de solo lectura) · `FormField optional` = etiqueta gris "Opcional" junto al label (el nombre accesible sigue siendo "<label> (opcional)") · `Input suffix` = unidad dentro del campo ("min", "días", "%", "clases"), leída por el lector de pantalla · etiquetas de una línea y filas alineadas sin márgenes "a mano" · **Nuevo alumno**: apoderado en panel a toda la altura con una guía antes de buscar; búsqueda Documento / Número / Buscar alineada aunque haya error · **Local**: columnas equilibradas (datos y reglas | ubicación y contacto), reglas en "Asistencia" y "Pagos y recuperaciones" con etiquetas cortas · confirmaciones destructivas con el mismo ícono de alerta · e2e `dialogs.spec.ts`. Decisión 31.
>
> **Cambios v2.27 (B16):** **eliminar un alumno borra su foto** del bucket privado (Ley 29733, minimización; antes quedaba para siempre): primero se borra el objeto y después la referencia `photo_path`, auditado por el sistema (`after.photo = 'removed: student deleted'`); si el bucket falla, el alumno se elimina igual y el **barrido diario de `POST /cron/maintenance`** (`DeletedPhotoPurger`, 200 por corrida) reintenta y limpia también los datos anteriores a B16; respuesta del cron con `deletedStudentPhotosRemoved` · restaurar devuelve al alumno sin foto (se vuelve a subir) · alumnos retirados (`WITHDRAWN`) no eliminados conservan la foto · sin migración ni cambios de la web. Decisión 30.
>
> **Cambios v2.26 (B14):** **despliegue en Railway** (detalle y fuente de verdad de la configuración: `docs/deploy/railway.md`) · imágenes Docker: `apps/api/Dockerfile` (Debian slim; `/opt/db` con la CLI de Prisma y el **pre-deploy** `deploy-db.mjs`), `apps/web/Dockerfile` (Next `output: 'standalone'`, `API_INTERNAL_URL` y `PHOTO_STORAGE_ORIGIN` como *build args*, `/healthz`), `docker/ops/Dockerfile` + `ops.sh` (cron `billing`/`maintenance`/`reminders` por la red privada y **backup diario** `pg_dump` → bucket `db-backups`, 30 días); la landing se publica **sin indexar** hasta activar `NEXT_PUBLIC_SITE_INDEXING=on` · **sin cron de correos** (Railway no baja de 5 min; la API despacha tras cada commit y cada 30 s) · **driver `s3`** propio (firma SigV4 con `node:crypto`, sin dependencias; Railway Buckets) en lugar de Supabase, variables `S3_*` · `redis://` permitido en producción solo en `*.railway.internal` · IP del cliente con `CLIENT_IP_HEADER=x-real-ip` (el borde de Railway sobrescribe `X-Real-IP`) · **rol `alq_app`** sin superusuario ni DDL (`BYPASSRLS` porque RLS no tiene políticas), creado en cada despliegue por `prisma/deploy/roles.sql`; las migraciones usan el dueño (`DIRECT_URL`) · admin inicial desde `SEED_ADMIN_*` en el pre-deploy (sin datos demo) · **PostgreSQL 18** en local, CI y producción (volumen local nuevo `pg18_data`); Redis 8 en local/CI y 8.2 en Railway (el volumen local no abre con una versión menor) · auditoría enmascara DNI aunque el llamador lo olvide · límite en las escrituras de `/users` · job `docker` en el CI (construye las 4 imágenes) y e2e con el servidor standalone · `railway.json` no se usa (obsoleto para servicios nuevos). Decisión 29.
>
> **Cambios v2.25 (F17):** **pantalla de carga masiva** `/admin/carga-masiva` (menú Administración → "Carga masiva", solo el admin del sistema; sin cambios de API ni de base de datos) en tres pasos: **Subir** (botón "Descargar plantilla" = la misma enviada al cliente, en `apps/web/public/plantillas/`, sin datos personales; arrastrar o elegir el `.xlsx`, revisado en el navegador antes de enviar: extensión y ≤ 5 MB; los errores del archivo completo se explican hoja por hoja y columna por columna) → **Revisar** (no escribe nada: tarjetas por hoja con nuevos, ya registrados y omitidos, deudas y uniformes; tabla de observaciones por hoja/fila/columna con filtros y **"Descargar observaciones (CSV)"** generado en el navegador, `;` y BOM para Excel, sin valores de celdas) → **Cargar** con confirmación (el mismo archivo y su `sha256`; si los datos del sistema cambiaron, 409, la revisión se repite sola y se pide confirmar de nuevo; aviso al cerrar la pestaña mientras carga) → **Resultado** (lo creado, filas no cargadas y "Cargar el archivo corregido") · **"Cargas anteriores"** con detalle de cada carga · apoderados sin autorización de datos: insignia **"Autorización pendiente"** y filtro en Apoderados (`?autorizacion=pendiente`) y **aviso en el inicio** para los admins del sistema y del local · e2e `imports.spec.ts` con `apps/e2e/fixtures/carga-e2e.xlsx`. Decisión 28.
> **Cambios v2.24 (B15):** **carga masiva desde Excel** (solo el admin del sistema, permiso nuevo `imports`) antes del despliegue · plantilla enviada al cliente (hojas Locales, Grupos, Planes, Apoderados, Alumnos) · `POST /imports/preview` (no escribe: conteos y problemas por hoja/fila/columna, nunca el valor de la celda) y `POST /imports` (el **mismo archivo**, `sha256`; vuelve a validar todo dentro de **una transacción** con candado: todo o nada) · se cargan solo las familias sin errores (las demás se listan y se corrigen en el Excel; al subirlo de nuevo lo ya cargado se salta) · los **locales deben existir**; **grupos con sus horarios y planes se crean** si faltan · apoderados **sin autorización de datos se cargan como pendientes** (sin cuenta de acceso hasta registrarla; `GET /guardians?consent=pending`) · "Deuda pendiente hoy" = un cargo OTRO · "Fecha del próximo pago" = ancla de cobro de la matrícula (no se cobran meses pasados) · "Uniforme entregado" = entrega registrada · lector .xlsx propio sobre fflate (sin dependencias nuevas, con límites contra bombas zip) · tabla `import_batches` (historial, mismo archivo nunca dos veces) y acción de auditoría `IMPORT` · **B15.1** (auditoría): lector XML lineal (etiquetas sin cerrar = archivo dañado, sin ReDoS), destinos solo dentro de `xl/`, hojas repetidas rechazadas, la carga bloquea los grupos para respetar el cupo y dos cargas simultáneas van en fila. Decisión 28.
> **Cambios v2.23 (F19):** **pantallas anchas, parte 2** (sin cambios de API ni de base de datos) · **página y filtros de todas las listas en la URL** (`?pagina=2&estado=ALL`, nombres en español; `lib/layout/list-params.ts` `useListParams`): "Atrás" desde una ficha vuelve a la misma página y filtros y el enlace se puede copiar; cada valor se valida al leerlo (uno inválido o editado vuelve al valor por defecto), los valores por defecto no se escriben y los cambios usan `history.replaceState` (no llenan el historial) · **el texto del buscador nunca va a la URL** (nombres y DNI de menores quedarían en el historial y en logs): se guarda por lista en `sessionStorage` (`alq-q:<lista>`, solo esta pestaña) · el enlace "← Alumnos/Apoderados/Grupos" de las fichas vuelve a la lista como se dejó (`alq-list:<ruta>`, solo la query string) · una página fuera de rango salta a la última · filas por página 25/50/100 también en Grupos, Planes, Clases canceladas, Dispositivos, Locales, Usuarios, Correos y Auditoría (Notificaciones no: la API permite hasta 50) · **portal en PC**: hasta 1280 px desde 1280 px, hijos en grilla (2 columnas, 3 desde 1536 px), ficha del hijo en **dos columnas** (QR, próxima clase, horario, recuperación y uniforme · asistencias del mes y pagos), Mi perfil en dos columnas; la pantalla del QR no cambia · fichas de apoderado (datos en 4 columnas) y de grupo (horarios 1/3 · alumnos 2/3 desde 1536 px) · reportes 2×2 y **4 en una fila** desde 1536 px · diálogos: alto máximo 85 % desde 1280 px con los botones siempre visibles y tamaño `xl` en dos columnas para "Nuevo alumno" y "Local" · e2e `wide.spec.ts`. Decisión 27 (ampliada).
> **Cambios v2.22 (F18):** **pantallas anchas, parte 1** (laptops y monitores; sin cambios de API ni de base de datos) · el scroll se mantiene cuando hace falta: el objetivo es **aprovechar el ancho** · contenido del admin hasta **1760 px** desde 1280 px (antes 1152 px fijos) · **barra lateral plegable** a íconos (≥ 1024 px; nombres para lectores de pantalla y como `title`; recordada en el navegador, `localStorage` `alq-sidebar`) · `lib/layout/media-query.ts`: `useMediaQuery` / `useScreenWidth` (`narrow` < 1280, `wide` 1280–1535, `xwide` ≥ 1536, los mismos cortes que `xl` y `2xl` de Tailwind) · **ficha del alumno**: una columna como antes por debajo de 1280 px, **dos columnas** en laptops (matrícula, apoderados, cuenta, uniforme y QR · cuotas y pagos y asistencias) y **tres** desde 1536 px (familia · matrícula · dinero y asistencias); cada sección se dibuja una sola vez y en orden de lectura · **inicio**: búsqueda y resumen del día lado a lado desde 1536 px · filtros en una fila en Alumnos, Apoderados y Asistencias · **paginación** con rango ("1–25 de 120") y **"Mostrar 25/50/100 por página"** en Alumnos, Apoderados, Cuotas, Pagos y Asistencias (recordado en el navegador, `alq-page-size`; la API ya acepta hasta 100) · móvil sin cambios · e2e `layout.spec.ts` (1366×768, 1536×730, 1920×1080 y celular). Decisión 27.
>
> **Cambios v2.21 (F16):** **pantallas de las observaciones del cliente, parte 2** (sin cambios de API ni de base de datos) · **correos de deuda**: botón **"Enviar aviso de deuda"** en "Cuotas y pagos" de la ficha del alumno (solo con deuda vencida, confirmación con el monto) y **"Enviar avisos a todos los morosos"** en Pagos → Vencidas con **vista previa** del local activo (alumnos con deuda, ya avisados hoy, sin apoderado con correo, cuántos se enviarán) y aviso de **modo de prueba** cuando el proveedor es `log` o `mailtrap-sandbox`; con "Todos los locales" pide elegir uno; visibles para los tres roles de administración (`billing.remind`: la **única** acción de cobros del admin general) · **escáner**: los rechazos de matrícula (`STUDENT_NOT_ENROLLED`, `ENROLLMENT_PAUSED`, `STUDENT_ON_LEAVE` y los mismos veredictos de la copia sin conexión) muestran una **alerta roja a pantalla completa** ("ALUMNO NO MATRICULADO" / "MATRÍCULA EN PAUSA" / "ALUMNO EN DESCANSO hasta …", sin registro manual) con **vibración larga** y **tono de error** generado por el navegador; la cámara se detiene hasta **"Siguiente alumno"**; botón **"Sonido sí/no"** recordado en el celular · **profesor**: "Prof. …" (o "Profesor por confirmar") en el horario del portal, **"Próxima clase"** con su profesor en el inicio del portal, la ficha del hijo y junto al QR (solo con conexión), etiqueta **"Sin profesor"** y filtro en Grupos (`coach=missing`), y aviso **"N grupos activos no tienen profesor"** en el inicio del admin con enlace a Grupos filtrado (`?profesor=sin`) · `.env.example` incluye `PAYMENT_OVERDUE` en `EMAIL_ENABLED_TEMPLATES` (ya estaba en el valor por defecto de B13) · e2e `f16.spec.ts`. Decisión 26.
>
> **Cambios v2.20 (F15):** **pantallas de las observaciones del cliente, parte 1** (F15 se divide: pago a cuenta, uniforme y descanso aquí; correos de deuda, alerta del escáner y profesor en **F16**) · **pago a cuenta**: tras un pago que deja un cargo con saldo y sin cronograma aparece **"Pago a cuenta: ¿cuándo paga el resto?"** (atajos "El resto en 15 días", "El resto en 2 partes", personalizado; la primera parte = lo ya pagado, en la fecha del cargo); botón **"Pago a cuenta" / "Cronograma"** en cada cargo abierto (crear, cambiar o **quitar** el cronograma); el cargo muestra sus partes con estado y la **próxima fecha**; **"Pagar en partes"** al crear un cargo manual ("50 % ahora y 50 % en 15 días", "3 partes"); el **recibo** imprime "A cuenta · saldo al … · próxima fecha …" en los cargos que siguen abiertos; el portal muestra el cronograma; las reglas de la API (2–6 partes, fechas ascendentes desde el vencimiento del cargo hasta +60 días, suma = neto) se validan en la web con mensajes en español antes de enviar · **uniforme**: tarjeta en la ficha (pendiente / entregado el … por …, qué se entregó, quién lo recibió, nota interna), **"Registrar entrega"** (con o sin cargo, independiente del pago) y **"Anular"** con motivo; etiqueta "Entregado el …" / "Uniforme sin entregar" en los cargos de uniforme; filtro **"Uniforme pendiente"** en la lista de alumnos con el único cambio de API de la tarea: **`GET /students?uniform=pending`** (cargo `UNIFORM` vigente sin entrega viva, misma regla que la tarjeta); el portal lo muestra en lectura (sin notas) · **descanso**: acción **"Registrar descanso"** en el menú de una matrícula activa (ficha del alumno y del grupo) con **vista previa calculada en la web** ("se corren N días", "Próxima cuota: … → …"; planes sin ciclo de matrícula: solo bloquea el QR) y la fecha real que devuelve la API al guardar; historial de descansos por matrícula con **"Terminar antes"** (devuelve los días no usados) y **"Anular"** con motivo; etiqueta **"En descanso hasta el …"** en la ficha, **"En descanso"** en la lista de la clase (sin botón de registro) y en el horario del portal · e2e `f15.spec.ts` (3 flujos) y `billing.spec.ts` cierra la pregunta del pago a cuenta. Decisión 25.
>
> **Cambios v2.19 (B13):** **observaciones del cliente** (el despliegue pasa a **B14**) · **pago a cuenta**: tabla `charge_installments` (2–6 partes numeradas, fechas ascendentes, suma = neto del cargo; trigger diferido `charge_installments_guard` lo revisa al COMMIT), `PUT/DELETE /charges/:id/installments` y `installments` opcional en `POST /charges`; los pagos llenan las partes en orden · **regla única de "vencido"** en SQL: `charge_next_due` (fecha del dinero más antiguo que se debe) y `charge_overdue_amount` (lo vencido antes del corte), usadas por escáner, copia offline, búsqueda, dashboard, reportes, recordatorios, estado de cuenta y correos; los recordatorios in-app avisan cada parte · **uniforme**: `uniform_deliveries` (una entrega viva por cargo, anulación con motivo), `GET/POST /students/:id/uniform-deliveries`, `POST /uniform-deliveries/:id/revoke`, `uniformDelivery` en el cargo, columna "Uniforme" del padrón · **descanso**: `enrollment_leaves` (≤ 90 días, sin solapes vivos), `GET/POST /enrollments/:id/leaves`, `POST /leaves/:id/end-early|cancel`; corre el ciclo de los planes `ENROLLMENT_CYCLE` (re-ancla la matrícula como al reanudar una pausa, mueve cargos ya emitidos y sus partes) · días de descanso fuera de las sesiones esperadas, lista de clase con `onLeave`, `leave` en matrícula/horario, copia offline con descansos · **correos de deuda** (plantilla `PAYMENT_OVERDUE`, activa por defecto): `POST /students/:id/debt-reminder`, `GET /debt-reminders/preview`, `POST /debt-reminders` (local activo, tope 500, 5/15 min); clave `debt-reminder:<alumno>:<fecha>`; permiso nuevo `billing.remind` (los tres administradores) y **excepción única** en `ReadOnlyGuard` para la acción `remind` · **QR sin matrícula**: `enrollments.ended_at` (instante del fin); escáner, registro manual, crédito de recuperación y sincronización offline responden `STUDENT_NOT_ENROLLED`, `ENROLLMENT_PAUSED` o `STUDENT_ON_LEAVE` antes de `NO_CLASS_NOW`; una captura offline cuenta solo si es anterior a `ended_at` · `GET /groups?coach=missing` · auditoría `CHARGE_PLAN_SET`, `UNIFORM_DELIVERED`, `LEAVE_REGISTERED`, `DEBT_REMINDER_SENT` · web: alerta roja del escáner (online y offline) y textos de error; pantallas en F15 · migración `20261116000000_b13_client_feedback`. Decisión 24.

> **Cambios v2.18 (F14):** **landing pública** de la academia, sin cambios en la API ni en la base de datos · nueva app `apps/landing` (`@alq/landing`, Next.js 16 con `output: 'export'`: HTML estático servido por **Caddy** en un servicio Railway `landing`, sin servidor Node) en el **dominio raíz** (`www` → raíz con 308); el sistema pasa a **`sistema.<dominio>`** (en B14) y **nunca se enlaza** desde la landing (prueba unitaria + `verify-f14.sh` revisan el HTML y el JS exportados) · páginas: inicio (portada, cifras, metodología, categorías por año de nacimiento calculadas por temporada, sedes, galería, testimonios reales, noticias, preguntas frecuentes, contacto), `/sedes/[slug]`, `/noticias`, `/noticias/[slug]`, `/privacidad` (Ley 29733, fotos de menores solo con autorización), 404 · contenido tipado en `src/content/*` con datos pendientes en `null` ("Próximamente", nunca en el JSON-LD); sedes en borrador = `noindex` y fuera del sitemap · **SEO**: metadata por página, canonical, Open Graph con imagen generada en el build, `sitemap.xml`, `robots.txt` (`Disallow: /` si el origen no es el dominio real), JSON-LD `SportsOrganization`, `SportsActivityLocation` (solo sedes confirmadas), `BreadcrumbList`, `NewsArticle`, `FAQPage` · fotos: `photos/<espacio>.jpg` → AVIF + WebP en 3 anchos con `sharp` en el build (espacios con marcador decorativo de la misma proporción mientras no hay foto) · fuentes autoalojadas (Barlow Condensed + Inter, `@fontsource`) · efectos sin librerías (CSS scroll-driven, marquee, contador con `IntersectionObserver`; se apagan con "reducir movimiento") · **web**: `robots.txt` con `Disallow: /` y cabecera `X-Robots-Tag: noindex, nofollow`. Decisión 23.
>
> **Cambios v2.17 (F13):** **e2e con Playwright** y **pulido PWA**, sin cambios en la API ni en la base de datos · nuevo paquete `apps/e2e` (`@alq/e2e`, solo `@playwright/test` y `qrcode` de desarrollo): 18 pruebas contra el **sistema real** (build de producción de la web con `next start` + API compilada + PostgreSQL + Redis con el seed de demostración), Chromium escritorio y celular emulado (Pixel 7): ingreso por rol (error, panel, portal, raíz por rol, alumno fuera del panel, cambio obligatorio de la contraseña temporal del administrador del sistema), **escaneo de QR con la cámara** (Chromium reproduce como cámara un video `.y4m` del QR firmado real; registra la asistencia en una clase abierta creada por el setup y muestra el aviso de cuota vencida sin bloquear), cobro en la ficha con su recibo, portal de la apoderada y del alumno (sus hijos, QR, sin acceso al panel), descarga del padrón en Excel y CSV (solo alumnos del local) y la app instalable (manifiesto, íconos, arranque en iPhone, inicio por rol también **sin Internet**) · **CI**: job `e2e` en paralelo al job `ci` en cada push (sube el reporte de Playwright si falla) · **PWA**: íconos PNG 192/512, maskable y de accesos directos, ícono de iPhone (180) y **11 pantallas de arranque de iPhone**, todos generados en el build con `next/og` desde el ícono de franjas (`lib/pwa/brand-art.tsx`, sin PNG en el repo) · manifiesto con `id: "/"`, fondo azul marino y **`start_url: /inicio`**: quien toma asistencia → escáner, otros administradores → panel, familias → QR de sus hijos (precacheada: funciona sin Internet con la sesión guardada) · accesos directos "Escáner" y "Mi QR" · **aviso "Hay una versión nueva del sistema"** con "Actualizar" / "Más tarde" (el service worker sigue sin `skipWaiting` propio; se busca versión nueva cada hora y al volver a la app) · revisión del precache: 69 entradas (~2,2 MB sin comprimir: todo `/_next/static` + 6 pantallas), sin cambios salvo `/inicio`. Decisión 22.
>
> **Cambios v2.16 (F12):** **accesibilidad WCAG 2.2 AA y modo oscuro** en toda la web, sin cambios en la API ni dependencias nuevas · **tokens semánticos** en `globals.css` (`surface`, `mist`, `line`, `field`, `ink`, `muted`, `heading`, `accent`, `accent-soft`, `primary`(+`-hover`/`-active`/`on-primary`), `focus`, `info`, `danger`/`success`/`warning`(+`-soft`), `danger-solid`) con valores claro y oscuro (`:root[data-theme="dark"]`); las pantallas ya no usan `bg-white` ni `text-navy-*` (la escala `navy-*` queda solo para lo que es azul marino en ambos temas: barra lateral, panel de ingreso, avisos, cámara) · **tema**: "Según el dispositivo" (por defecto), "Claro" u "Oscuro" en el menú de la cuenta (admin y portal), guardado solo en este navegador (`localStorage` `alq-theme`, nunca en la API); un script en línea constante aplica el tema antes del primer pintado (sin parpadeo) e **imprime siempre en claro**; el **QR** y el **recibo** son siempre blancos (`theme-light`) · **contraste** comprobado por pruebas en ambos temas (texto ≥ 4,5:1; bordes de campos, anillo de foco, botón principal y barras del gráfico ≥ 3:1): se corrigen el borde de los campos (antes 1,4:1 → token `field`) y el anillo de foco sobre la barra azul marino (antes 2,8:1 → blanco con `on-navy`) · **foco visible** también en los ítems de menú (`menuItemClass` compartido) · **objetivos táctiles** de 44 px en pantallas táctiles (`pointer-coarse:`) para botones pequeños, chips de filtro, chip de sincronización y enlaces de teléfono/correo · **nombre accesible = texto visible** (WCAG 2.5.3) en el menú de la cuenta y el logo del portal · `h1` en la página del recibo · `prefers-reduced-motion` · auditado con axe-core en Chrome (31 pantallas × 2 temas × celular/escritorio y 28 diálogos: 0 violaciones). e2e con Playwright y pulido PWA pasan a **F13**. Decisión 21.
>
> **Cambios v2.15 (F11):** **pantallas de reportes y auditoría** sobre la API existente (B12 `/reports/*`, B4 `/audit-logs`), sin cambios en la API ni dependencias nuevas · **`/admin/reportes`** (staff): cuatro tarjetas (padrón, asistencia, pagos recibidos, morosidad) con sus filtros y los botones **Descargar Excel** y **CSV**, alcance del selector de local, rangos validados antes de pedir (92 / 366 días), sin conexión deshabilitado, aviso de datos de menores y de que cada descarga se audita · **`/admin/auditoria`** (SYSTEM_ADMIN y GENERAL_ADMIN): lista con filtros de acción, entidad, local y fechas (días completos de Lima) y diálogo **"Ver cambios"** con los campos antes/después como texto (solo los que cambiaron; casilla para ver el resto), IP y registro, más "Historial de este registro" y "Solo este usuario" · la descarga usa el nuevo `apiDownload` de `lib/api/client.ts` (mismas reglas de sesión y errores que `apiFetch`, nombre de archivo saneado) · el menú ya no tiene entradas "Pronto" · accesibilidad, e2e con Playwright y pulido PWA pasan a **F12**. Decisión 20.
>
> **Cambios v2.14 (B12):** **búsqueda inteligente, dashboard y reportes** en la API y la web conectada · `GET /search` (`search.read`, `q` de 2–80 caracteres validado en el servidor, orden DNI exacto › prefijo de DNI › correo › celular › palabras › contiene › parecido con `pg_trgm` + `unaccent` sobre los índices de B2; apoderados solo a través de hijos vivos en alcance; **sin caché Redis**: guardaría datos personales y casi no se repite) · `GET /dashboard?date` (`reports.read`, hasta 366 días atrás; asistencias presentes y tardanzas por separado, **esperados** = alumno + grupo con matrícula vigente ese día, clase ese día de semana y sin cancelación; activos, morosidad, ingresos del mes hasta la fecha, 7 días y 5 mayores deudas; caché `dash:{alcance}:{fecha}` 2 min) · **reportes** `GET /reports/students|attendance|payments|overdue?format=csv|xlsx` (padrón, asistencia detalle/resumen con %, caja con hoja Resumen, morosidad; datos completos para el staff — DNI, apoderado principal y celular —, nunca correo ni dirección; GENERAL_ADMIN también exporta; tope 20 000 filas ⇒ 422 `REPORT_TOO_LARGE`; cada exportación auditada `EXPORT` sin datos personales; `rl:report-export` 30/15 min) · CSV UTF-8 con BOM, `;`, CRLF y **protección contra inyección de fórmulas**; XLSX propio (SpreadsheetML + `fflate`, sin fórmulas) · la web usa la API real en búsqueda y dashboard y se **borra `lib/mocks`**; las pantallas de reportes quedan para F11. Decisión 19.
>
> **Cambios v2.13 (F10):** **notificaciones en la web** sobre la API B11, sin cambios en la API ni dependencias nuevas · se borran los datos de ejemplo de notificaciones (`lib/mocks/demo-notifications.ts`; `lib/mocks` queda solo para búsqueda y dashboard hasta B12) y los tipos pasan a `@alq/shared` · **campana** (admin y portal): el contador sale de `GET /notifications/unread-count` cada minuto con la pestaña visible y conexión (también al volver a la pestaña); las últimas 5 se piden **solo al abrirla**; un aviso con destino es un enlace que lo marca como leído, el resto se marca al tocarlo; "Marcar todas" y "Ver todas"; sin campana con la sesión offline · **destinos** (`lib/notifications/links.ts`, ids validados como UUID): resumen de cuotas → `/admin/pagos`, conflictos de sincronización → `/admin/sincronizacion`, aviso de un alumno → su ficha (admin) o `/portal/alumno?id=` (portal) · `/admin/notificaciones` (local activo con `x-site-id`; "Todos los locales" = sin cabecera) y **`/portal/notificaciones`** (nunca `x-site-id`) con filtro Todas/Sin leer, páginas de 20, marcar una/todas y "Ver detalle" · **Mi perfil**: "Recibir comunicados de la academia por correo" (solo comunicados generales; el aviso diario de asistencia llega al apoderado principal igual) · **`/admin/correos`** (solo SYSTEM_ADMIN, `notifications.manage`; menú Administración → "Correos"): enviados hoy/mes, en cola, fallidos ("Ver fallidos"), proveedor y correos activados (`GET /email-outbox/stats`), lista con filtros de estado, tipo, local y fechas (`GET /email-outbox`, correo enmascarado, nunca el payload) y **Reintentar** con confirmación solo para fallidos de un tipo activado y nunca restablecer contraseña (`POST /email-outbox/:id/retry`, auditado) · Reportes y Auditoría del menú pasan a "Pronto" de **F11**. Decisión 18.
>
> **Cambios v2.12 (B11):** **notificaciones y correo** · proveedor **Mailtrap** (Email API; plan gratis 4.000/mes y 150/día, Basic sin límite diario) en lugar de Resend, llamado con `fetch` sin SDK; `MAIL_PROVIDER` = `mailtrap` (producción, obligatorio) · `mailtrap-sandbox` (bandeja de prueba) · `log` (desarrollo/tests: nada sale de la API) · **ahorro de envíos (decisión 17)**: por defecto solo se envían **un correo de asistencia por alumno y día** (clave `attendance-day:<alumno>:<fecha>`) **al apoderado principal** (o el vínculo más antiguo si no hay principal), con el aviso de cuota vencida, y el de **restablecer contraseña**; recibos, clases canceladas y recordatorios quedan solo in-app (`EMAIL_ENABLED_TEMPLATES` los vuelve a encender sin cambiar código); sin tope de envíos en el sistema (el cliente paga el plan que necesite) · "Recibir correos" del apoderado queda para comunicados generales futuros · paquete `@alq/email` con plantillas **React Email** (HTML + texto, español, enlaces solo a `APP_URL`, payload validado con Zod) · **dispatcher** del outbox: envío tras el commit y cada 30 s en la API + sweeper `POST /cron/email`; reclamo con `FOR UPDATE SKIP LOCKED` y lease de 2 min, reintentos 1/5/15/60 min hasta 5 intentos, 400/422 y payload inválido = `FAILED` sin reintento, plantillas apagadas = `CANCELLED` · **API in-app** `/notifications` (lista ≤ 50, no leídas, marcar una/todas; solo las propias, `@SelfService`, `x-site-id` acota para staff) · **recordatorios in-app** `POST /cron/reminders` 08:00 Lima (por vencer N días antes, vencida el primer día y cada 7 días, resumen diario al admin del local; idempotentes con `notifications.dedupe_key`) · **mantenimiento** `POST /cron/maintenance` (borra `resetUrl` de correos enviados, cancela resets vencidos, purga sesiones y tokens vencidos, retención de outbox 90 días y notificaciones leídas 180 días) · **soporte** `/email-outbox` (SYSTEM_ADMIN: lista con correo enmascarado, contador de envíos del día/mes, reintento auditado de fallidos) · migración `20261113000000_b11_notifications`. Decisión 17.
>
> **Cambios v2.11 (F9):** **portal de familias** (apoderado y alumno) sobre la API existente, sin cambios en la API ni dependencias nuevas: `/portal` (el apoderado con varios hijos elige uno — tarjeta con horario, estado de pagos y acceso al QR —; con un solo alumno, o la cuenta del propio alumno, se abre su ficha) · `/portal/alumno?id=` (foto con URL firmada, **horario** semanal por grupo, **asistencias por mes** en calendario con resumen y detalle — un mes por petición, hasta 12 meses atrás —, **pagos** solo para el apoderado: estado, por pagar, próximo vencimiento, saldo a favor, día de pago, cuotas y últimos pagos con su n.º de recibo, y **clases de recuperación**) · `/portal/qr#<alumno>` (**QR grande** que mantiene la pantalla encendida y **funciona sin Internet**: el celular guarda la imagen del QR de los hijos del usuario — tabla `familyQrs` de IndexedDB —, se actualiza en cada conexión, se borra al cerrar sesión o si entra otro usuario; sesión offline de familias de **30 días** que solo abre esa pantalla; el service worker precachea `/portal` y `/portal/qr`) · `/portal/perfil` (solo apoderado: celular, dirección y recibir correos; **autorización de imagen** con confirmación y aviso de borrado de fotos; nombre, documento y correo solo lectura) · el portal nunca envía `x-site-id` y solo escribe `PATCH /guardians/me` · sin campana de notificaciones hasta B11 · sin recibos imprimibles para familias (el recibo por correo es B11). Decisión 16.
>
> **Cambios v2.10 (F8):** **cuotas y pagos en la web** sobre la API B10, sin cambios en la API ni dependencias nuevas: `/admin/pagos` (cuotas y cargos del local — vista por defecto **vencidas** — y pagos recibidos con filtros de método y fechas) · **registrar pago** (alumno buscado o desde una cuota/ficha; reparto **automático** a las cuotas más antiguas con saldo a favor, **cuotas elegidas** o **pago adelantado** de 1 a 12 meses de una matrícula; fecha hasta 59 días atrás; un `clientRef` UUID v7 por diálogo, reutilizado al reintentar) · **recibo imprimible** `/admin/pagos/recibo?id=` (imprimir o guardar PDF desde el navegador; nunca imprime la nota interna; "no es comprobante electrónico SUNAT") · **cargos manuales** (matrícula, uniforme, torneo, otro), **exonerar** cuota y **anular** pago con motivo auditado · **cuenta del alumno** en su ficha (estado, pendiente, vencido, saldo a favor, mensualidad neta y día de pago por matrícula, cuotas, últimos pagos) y **clases de recuperación** · **cancelación de clases** desde la ficha del grupo (día completo o un horario) y pantalla `/admin/clases-canceladas` (lista por local, revertir con motivo) · **cobro sin conexión** (comando `PAYMENT` de B9/B10): desde el escáner sin conexión (botón y alerta de deuda de una lectura) con búsqueda en la copia del local, **recibo provisional** `P-<celular>-<n>` (contador por usuario en IndexedDB), y desde el diálogo de pago cuando la petición falla por la red (mismo `clientRef`: si el intento llegó, la sincronización responde `duplicate`); la bandeja muestra el número definitivo y enlaza al recibo · el menú abre "Cuotas y pagos" y agrega "Clases canceladas". Decisiones 14–15.
>
> **Cambios v2.9 (F7):** **modo sin Internet** en la web: service worker Serwist (`@serwist/turbopack`, `/serwist/sw.js` generado en el build; precache de `/_next/static`, `/admin/escaner`, `/admin/sincronizacion` y `/~offline`; `/api/*` y RSC nunca se guardan; sin `skipWaiting`) · PWA instalable (`/manifest.webmanifest`, inicio en el escáner) · IndexedDB con Dexie (`alq-offline`: sesión, dispositivo, copia del local y cola, todo por usuario) · **escáner híbrido**: con conexión sigue `POST /attendance/scan` (ahora con el `deviceId` registrado); sin conexión o si la petición falla en el camino (red, 5xx) la MISMA lectura (mismo `clientRef`) se evalúa con la copia del local (B9: ventana, tardanza, matrícula, deuda — resultado provisional) y entra a la cola · registro manual sin conexión (búsqueda por nombre/DNI en la copia, clase de hoy, sin créditos de recuperación) · sincronización por local con `POST /offline/sync` (orden de captura, lotes ≤ 100, `deviceNow` al enviar, un solo envío por navegador con Web Locks; al volver la conexión, cada minuto con pendientes y tras un escaneo online exitoso) · **sesión offline de 72 h** (§7.5): el último `/me` confirmado por el servidor para roles que toman asistencia; sin conexión solo abren el escáner y la bandeja · cerrar sesión con pendientes pide confirmación, borra la sesión y la copia del local (DNI) y conserva la cola para el mismo usuario · pantallas `/admin/sincronizacion` (pendientes, conflictos con registro manual o descarte, rechazadas, enviadas de los últimos 3 días) y `/admin/dispositivos` (SYSTEM_ADMIN bloquea) · chip de estado en la barra superior · dependencias `dexie`, `serwist`, `@serwist/turbopack` (+ `esbuild` y `fake-indexeddb` de desarrollo) y `overrides` de pnpm para `zod`/`glob` de Serwist. Sin cambios en la API. Pagos offline: F8.
>
> **Cambios v2.8 (F6):** **escáner QR** `/admin/escaner` (SYSTEM_ADMIN y SITE_ADMIN; exige un local: con "Todos los locales" pide elegirlo) con la cámara trasera del celular desde el navegador: `BarcodeDetector` nativo donde existe y **jsQR** (única dependencia nueva, cargada bajo demanda) en Safari/Firefox; los cuadros nunca salen del celular · antes de llamar a la API la web descarta textos que no son `ALQR1` y verifica la **firma Ed25519** con la clave pública de `GET /qr/public-key` (sin `NEXT_PUBLIC_QR_PUBLIC_KEY`; sin soporte Ed25519 en el navegador decide solo la API) · `POST /attendance/scan` con `x-site-id` y `{qr, clientRef}` (UUID v7 por lectura; "Reintentar" tras un error de red reutiliza el mismo `clientRef`, nunca duplica; la misma lectura repetida en 5 s se ignora) · resultado grande con foto firmada + nombre, Presente/Tardanza, "Ya estaba registrado", **aviso ámbar de cuota vencida (no bloquea)**, QR reemplazado, alumno no activo o de otro local; `409 NO_CLASS_NOW` muestra las clases de hoy y los créditos de recuperación y ofrece el **registro manual** (con crédito de recuperación si tiene) · `/admin/asistencia`: asistencias del día por local activo (filtros de grupo, estado y forma de registro; corrección con motivo) y acceso a la **lista de una clase** `/admin/asistencia/clase?grupo=&fecha=` (`GET /attendance/session` sin `x-site-id`: quiénes debían venir, quiénes llegaron; registro manual de los que faltan y corrección) · ficha del alumno: **QR** bajo demanda (imagen `data:` del SVG de la API, nunca HTML; no queda en caché), descarga y "Generar QR nuevo" (rotación con motivo opcional) y **asistencias de los últimos 3 meses** · la ficha del grupo enlaza su lista de asistencia. Sin cambios en la API.
>
> **Cambios v2.7 (F5):** pantallas `/admin/grupos` (lista por local activo con `x-site-id`, búsqueda, filtro de estado y de día, "Ver eliminados" solo SYSTEM_ADMIN; alta del grupo con su horario semanal), ficha estática `/admin/grupos/ficha?id=` (datos, editar, eliminar/restaurar, horario: agregar/editar/quitar clases, alumnos matriculados con sus acciones) y `/admin/planes` (planes de cuota: crear, editar, archivar/reactivar; nuevos solo `ENROLLMENT_CYCLE` o `CALENDAR_MONTH`; modalidad bloqueada con matrículas abiertas) sobre la API de B7/B10 · sección **Grupos y cuotas** en la ficha del alumno: matrícula en un grupo de SU local (grupos y planes pedidos con `x-site-id` = local del alumno), plan opcional, descuento en % o S/ con motivo, fecha de inicio, `billingAnchorDate` para alumnos que ya pagaron fuera del sistema, `allowOutOfCategory` cuando su año de nacimiento queda fuera del rango; pausar/reanudar, cambiar plan o descuento (rige desde la próxima cuota) y finalizar · horas en `HH:MM` de Lima y cruces de horario revisados en el formulario antes de llamar a la API · dinero siempre como texto y en céntimos (nunca `float`) · campo `makeupCreditDays` en el formulario de locales. Sin dependencias nuevas ni cambios en la API.
>
> **Cambios v2.6 (B10 + hosting):** **hosting en Railway** (web, API, Postgres 17, Redis 8, servicio cron y bucket S3 privado en un solo proyecto) en lugar de Vercel + Supabase + Upstash: API como servidor Node persistente en Docker, correos por outbox tras el commit + sweeper (sin `waitUntil`), cron = endpoints HTTP con `CRON_SECRET` (§12) · **regla de cobro del cliente** (§7.3): mensualidad anclada al día de inicio (15/11 → 15/12; 31/01 → 28/02 → 31/03), vence el primer día de su período, pagar tarde no mueve el ciclo, monto fijo con descuento por alumno en % o en soles, faltas sin compensación, clases canceladas por la academia ⇒ crédito de recuperación · **B10 implementado**: emisión de mensualidades al matricular, al reanudar y por `POST /cron/billing` (horizonte 7 días o los días de aviso del local, idempotente) · `ENROLLMENT_CYCLE` sin `cycleDays` · matrícula con `discountPercent` y `billingAnchorDate` (alumnos migrados del Excel) · cargos manuales y condonación (`/charges`, `CHARGE_WAIVED`) · pagos (`/payments`: recibo correlativo por local, asignación a cargos elegidos y luego a los más antiguos, saldo a favor que se aplica a los cargos siguientes, `advancePeriods` para pago adelantado, anulación que reabre cargos; idempotente por `clientRef`) · estado de cuenta `GET /students/:id/billing` (staff y apoderados) · comando offline `PAYMENT` · cancelación de clases y créditos de recuperación (`/class-cancellations`, `GET /students/:id/makeup-credits`, registro manual con `makeupCreditId`, `NO_CLASS_NOW` informa `makeupCredits`) · `sites.makeupCreditDays` · variable `CRON_SECRET` · migración `20261112000000_b10_billing`.
>
> **Cambios v2.5 (F4):** pantallas `/admin/alumnos` y `/admin/apoderados` (listas por local activo con `x-site-id`, búsqueda, filtro de estado, "Ver eliminados" solo SYSTEM_ADMIN) y fichas estáticas `/admin/alumnos/ficha?id=` y `/admin/apoderados/ficha?id=` (el id se valida como UUID antes de llamar a la API; la ficha no envía `x-site-id`: la API la acota por rol y responde 404 fuera de alcance) sobre la API de B6 · alta de alumno con su apoderado principal: se busca el documento (`GET /guardians/lookup`) y el apoderado existente se vincula **por documento** (nunca por id) o se crea con el consentimiento de datos obligatorio (Ley 29733) · ficha del alumno: edición (solo cambios), estado, traslado de local, eliminar/restaurar, apoderados (agregar, editar vínculo, hacer principal, quitar), **foto** (el navegador la redimensiona a ≤ 640 px y la vuelve a codificar como JPEG ≤ 1 MB, sin metadatos EXIF/GPS; se muestra con la URL firmada de corta duración, `referrerPolicy=no-referrer`; exige autorización de imagen) y **cuenta del portal** (crear, restablecer contraseña, activar/desactivar; contraseña temporal mostrada una sola vez) · ficha del apoderado: datos, hijos, autorizaciones (datos: solo se registra; imagen: se da o se retira, con aviso de borrado de fotos) y cuenta · CSP `img-src` + origen de Supabase Storage (`PHOTO_STORAGE_ORIGIN`, obligatorio en producción) · la búsqueda inteligente abre las fichas solo con datos reales (no con los de ejemplo) · `agentRules: false` en `next.config.ts` (evita que `next dev` cree `apps/web/AGENTS.md`). Sin dependencias nuevas ni cambios en la API.
>
> **Cambios v2.4 (F3):** pantallas `/admin/locales` (todo el staff lee; SITE_ADMIN solo sus locales; SYSTEM_ADMIN crea, edita, elimina y restaura, con filtro "Ver eliminados") y `/admin/usuarios` (solo SYSTEM_ADMIN; los demás roles ven "Sin acceso" sin llamar a la API) sobre la API de B5 · ficha del local con ubicación: enlaces a Google Maps/OpenStreetMap y mapa OpenStreetMap **bajo demanda** (iframe con `sandbox` y `no-referrer`; la CSP agrega solo `frame-src https://www.openstreetmap.org`); el formulario toma las coordenadas de un enlace largo de Google Maps/OSM (los enlaces cortos no las traen y la web nunca los sigue); un `mapsUrl` guardado solo se muestra como enlace si cumple la misma regla que la API · formularios con esquemas en español que reflejan los de `@alq/shared` (las pruebas demuestran formulario ⊆ API) y PATCH solo con los campos cambiados (sin cambios ⇒ sin petición) · contraseñas temporales mostradas **una sola vez** en un diálogo y descartadas de la caché (`gcTime: 0` + `reset`) · cambios de locales refrescan `/me` (selector de local) · pruebas negativas pendientes de la auditoría de F2. Sin dependencias nuevas ni cambios en la API.
>
> **Cambios v2.3 (F2):** layout admin (`AdminShell`): barra lateral azul marino filtrada por rol con la misma matriz `PERMISSIONS` de la API (entradas futuras visibles como "Pronto"), cajón en móvil, barra superior con selector de local, campana de notificaciones y menú de cuenta · selector de local = cabecera `x-site-id` (un local ⇒ fijo; varios ⇒ "Todos los locales" o uno; guardado por pestaña y usuario en `sessionStorage`, revalidado contra `/me`, se borra al cerrar sesión; `SITE_FORBIDDEN` refresca `/me`) · claves de TanStack Query con el local · dashboard con indicadores del día, gráfico de 7 días, mayores deudas y **búsqueda inteligente** (sin tildes, DNI, celular, tolerante a errores) · página `/admin/notificaciones` · contratos previstos de `/search`, `/dashboard` (B12) y `/notifications` (B11) con **datos de ejemplo** en `lib/mocks` mientras no existan (la UI lo indica) · `?next=` rechaza cualquier carácter no ASCII (homoglifos). Sin dependencias nuevas ni cambios en la API.
>
> **Cambios v2.2 (F1):** base de `apps/web`: Tailwind 4 con tema azul marino/blanco (tokens en `globals.css`, fuente del sistema, sin fuentes externas), componentes estilo shadcn/ui escritos a mano sobre `radix-ui` (sin CLI), TanStack Query 5, React Hook Form + Zod 4 · `lib/api/client.ts`: única puerta a la API (mismo origen `/api/v1`, cookies, `x-site-id`, errores RFC 9457 → `ApiError` con mensajes es-PE; ante `401 UNAUTHORIZED` hace **un** `POST /auth/refresh` compartido entre peticiones paralelas y reintenta **una** vez) · pantallas `/ingresar`, `/olvide-contrasena`, `/restablecer-contrasena` (el token se borra de la barra de direcciones y la página envía `no-referrer`) y `/cambiar-contrasena` (obligatorio con `mustChangePassword`) · `?next=` validado contra open redirect y limitado al área del rol · esqueletos `/admin` (staff) y `/portal` (familias) · **sin `proxy.ts`**: las cookies de sesión tienen `Path=/api` (B4), así que el navegador no las envía a las páginas; la protección de rutas es un `AuthGate` en el cliente (`GET /me`) y las páginas son cascarones estáticos sin datos (la API sigue siendo la única autoridad) · CSP estática sin nonce (compatible con el precache offline de F7) · `API_INTERNAL_URL` se fija **al compilar** la web (los rewrites quedan en el build).
>
> **Cambios v2.1 (B9):** sincronización offline: `GET /offline/roster?deviceId&since` (solo dispositivo propio y no revocado; alumnos completos o delta por `updated_at` del alumno o sus matrículas con 5 min de solape; `studentIds`, grupos con horarios y deudas siempre completos; datos mínimos sin apoderados ni contactos; clave pública QR incluida; `no-store`) · `POST /offline/sync` (lotes de 1–100 comandos `ATTENDANCE_SCAN`/`ATTENDANCE_MANUAL`, validados uno por uno, corrección de reloj `serverNow − deviceNow`, rechazo de capturas > `OFFLINE_MAX_AGE_HOURS` o en el futuro, orden por hora de captura, mismas reglas que B8 a la hora de captura, resultado `applied | duplicate | conflict | rejected` por comando, auditoría `OFFLINE_SYNC` por lote y notificación in-app si hay conflictos) · QR rotado después de la captura se acepta · dispositivo revocado ⇒ 403 en roster y sync · variable `OFFLINE_MAX_AGE_HOURS` · sin migración.
>
> **Cambios v2.0 (B8):** QR firmado Ed25519 (`GET /students/:id/qr` con payload + SVG y `no-store`, visible para staff en alcance, apoderados del alumno y el propio alumno · `POST /students/:id/qr/rotate` solo gestores, `qrVersion+1`, auditado `QR_ROTATED` · `GET /qr/public-key` con sesión) · clave `QR_SIGNING_PRIVATE_KEY` (semilla de 32 bytes base64url, solo en la API; la pública se deriva) · verificación offline con WebCrypto en `@alq/shared` (`parseQrPayload`/`verifyQrSignature`) · escaneo online `POST /attendance/scan` (local activo, `clientRef` UUID v7 idempotente, ventana `inicio − apertura … fin`, `LATE` tras la tolerancia, matrícula PAUSED = sin clase, `ALREADY_RECORDED` sin duplicar, `pg_advisory_xact_lock` por alumno contra dos celulares a la vez) · deuda vencida = alerta (`hadOverdueDebt` + resumen en la respuesta, caché Redis `debt:{studentId}` 10 min) · notificación in-app + `email_outbox` por apoderado en la misma transacción (envío en B11) · registro manual `POST /attendance` (motivo obligatorio, ≤ 60 días atrás, requiere matrícula que cubra la fecha, auditado) · corrección `PATCH /attendance/:id` (estado/nota con motivo, `ATTENDANCE_OVERRIDE`) · listados `GET /attendance`, `GET /attendance/session` (lista del grupo del día) y `GET /students/:id/attendance` (familias sin notas ni registrador) · reloj inyectable `Clock` · dependencia `qrcode` · migración `20261111000000_b8_attendance_checks`.
>
> **Cambios v1.9 (B7):** grupos (`/groups`: por local, nombre único por local, categoría por años de nacimiento, cupo; no se borran con matrículas abiertas) · horarios semanales (`/groups/:id/schedules`: hora Lima `HH:MM`, 15 min–6 h, sin solapes en el grupo, máx. 14) · planes de cuota (`/fee-plans`: montos como texto decimal PEN, campos coherentes con el modo de cobro, se archivan con `isActive=false`; con matrículas abiertas no cambia el modo ni baja de su mayor descuento) · matrículas (`/enrollments`: alumno, grupo y plan del mismo local; ACTIVE ↔ PAUSED, `end` = ENDED terminal; abierta = ACTIVE+PAUSED: ocupa cupo y bloquea borrar/mover/retirar al alumno; fuera de categoría solo con `allowOutOfCategory`, auditado) · horario del alumno `GET /students/:id/schedule` (apoderado con montos, alumno sin montos) · bloqueo alumno → grupo → plan · acción `manage` en la matriz para rutas staff-only de apoderados · migración `20261110000000_b7_groups_enrollments`.
>
> **Cambios v1.8 (B6):** alumnos (`/students`: staff por local, apoderado ve a sus hijos, alumno a sí mismo; mover de local requiere ambos locales en alcance y sin matrículas activas) · apoderados (`/guardians`: visibles para el staff a través de sus hijos vivos en alcance; se crean siempre con un alumno; vínculo con un apoderado existente **por documento**, nunca por id; perfil propio en `/guardians/me`) · vínculos 1–4 con un único principal (índice único parcial) · consentimientos Ley 29733: datos obligatorio, imagen opcional; retirar el último consentimiento de imagen elimina la foto · fotos en bucket privado vía `infra/storage` (Supabase en producción, driver `local` con URLs firmadas HMAC en desarrollo/pruebas), bytes validados por firma mágica · cuentas de portal opcionales para alumnos (usuario = documento) y apoderados (usuario = email) con contraseña temporal única · auditoría con documentos enmascarados · migración `20261109000000_b6_people_checks`.
>
> **Cambios v1.7 (B5):** locales con ubicación completa y configuración (`/sites`: SITE_ADMIN solo ve sus locales, fuera de alcance = 404, código inmutable, no se elimina con alumnos activos, restaurar = INACTIVO) · usuarios staff (`/users`, solo SYSTEM_ADMIN): contraseña temporal mostrada una sola vez (`no-store`, cambio obligatorio), cambios de rol/estado/locales revocan sesiones, eliminar revoca sesiones y dispositivos, protección del último SYSTEM_ADMIN con `pg_advisory_xact_lock`, nadie modifica su propio rol/estado · CHECKs de `sites` (migración `20261108000000_b5_site_checks`) · validación única por el pipe global (los servicios no re-validan) · filtros booleanos estrictos (`BooleanQuerySchema`).
>
> **Cambios v1.6 (B4):** autenticación con cookies `httpOnly` (access JWT HS256 15 min + refresh opaco rotativo 7 días con detección de reutilización) · guards globales `Origin → Auth → RateLimit → ReadOnly → Permission → SiteScope` con denegación por defecto y `AccessContext` leído de Postgres en cada request · `scopeWhere`/`assertSiteAccess` contra IDOR · bloqueo tras 5 fallos y rate limit en Redis (con respaldo en memoria) · recuperación de contraseña por token de un solo uso · auditoría append-only · dispositivos offline revocables · sesiones de BD en UTC (migración `20261107000000_database_timezone_utc`).
>
> **Cambios v1.5 (B3):** núcleo de la API: configuración validada con Zod al arrancar (falla listando solo nombres de variables) · errores RFC 9457 con códigos estables en `@alq/shared` · validación global Standard Schema · logs pino con `x-request-id` y redacción de datos personales · `GET /health/ready` (Postgres obligatorio, Redis opcional ⇒ `degraded`) · helmet + límite de 1 MB · Swagger solo en desarrollo · CI con Redis para e2e.
>
> **Cambios v1.4 (B2):** migraciones en 3 pasos (extensiones → init → SQL extra) · `pg_trgm`/`unaccent` en el esquema `extensions` · índices trigram de DNI/celular declarados en `schema.prisma` · seed idempotente con datos demo (prohibidos en producción) · pruebas de integración contra Postgres real · CI con Postgres, `migrate deploy` y chequeo de drift.
>
> **Cambios v1.3:** puertos locales 5433/6380 (5432/6379 los usa otro proyecto) · pnpm 12 (`allowBuilds`, sin `pnpm-workspace.yaml` anidados) · variables de entorno declaradas en `turbo.json` · `next typegen` antes del typecheck.
>
> **Cambios v1.2:** NestJS 12 (ESM) en lugar de 11 · Vitest como único runner de tests · validación con Standard Schema nativo de Nest 12 · flujo Git: commit y push solo tras auditoría aprobada (§17).
>
> **Cambios v1.1:** deuda = solo alerta (nunca bloquea) · email por cada asistencia · modelo de cobro flexible (regla final pendiente del cliente) · ubicación completa de locales · búsqueda inteligente en el dashboard · **modo sin Internet (offline-first)** · QR firmado con Ed25519 (verificable sin conexión).

---

## 1. Resumen

Aplicación web (sin app móvil nativa) para gestionar alumnos, apoderados, horarios, asistencia por QR, cuotas/pagos y notificaciones de una academia con **varios locales**. El administrador del local escanea con la cámara de su celular desde el navegador (PWA instalable), **incluso sin Internet**; el alumno muestra su QR desde su celular.

Principios:

1. **Multi-local desde el día 1**: toda consulta de datos operativos se filtra por `siteId` en el backend (nunca se confía en el frontend).
2. **El backend es la única fuente de verdad de permisos**. El frontend solo oculta/enseña UI.
3. **Offline-first en la operación diaria**: el escáner de asistencia y el registro de pagos funcionan sin conexión y se sincronizan al volver Internet, sin duplicados.
4. **Portátil**: web y API como contenedores Docker sin depender de funciones propias de una plataforma; correos vía *transactional outbox* (envío tras el commit + sweeper por cron); los jobs programados son endpoints HTTP protegidos con `CRON_SECRET`, así cualquier programador (servicio cron de Railway, Render, un VPS) los puede invocar.
5. **Escalable por módulos**: monorepo con paquetes compartidos; nuevos módulos (torneos, uniformes, evaluaciones físicas…) se agregan como módulos NestJS + tablas nuevas sin tocar el núcleo.
6. **Datos de menores** (Ley 29733, Perú): mínimo necesario, consentimiento del apoderado, fotos en bucket privado, auditoría.

---

## 2. Stack y versiones

| Capa | Tecnología | Versión a fijar | Nota |
|---|---|---|---|
| Runtime | Node.js | **24 LTS** (≥ 24.11) | `nvm` en WSL |
| Lenguaje | TypeScript | **6.x** | Es el que fija NestJS 12. No usar 7.x (compilador Go) hasta que Next/Nest/Vitest lo soporten oficialmente |
| Gestor de paquetes | pnpm + Turborepo | **pnpm 12** · turbo 2 | Monorepo. pnpm 12: builds permitidos con `allowBuilds:` (ya no `onlyBuiltDependencies`); un solo `pnpm-workspace.yaml` en la raíz. Turbo 2 filtra variables de entorno: declararlas en `turbo.json` |
| Frontend | Next.js (App Router) + React | **Next 16.x** estable · React 19 | `src/proxy.ts` (antes `middleware.ts`) · salida `standalone` para Docker |
| UI | Tailwind CSS 4 + shadcn/ui + lucide | latest | Componentes accesibles |
| Datos en cliente | TanStack Query 5, React Hook Form + Zod | latest | Schemas Zod compartidos |
| Offline | Serwist (`@serwist/turbopack`) + IndexedDB (Dexie) | latest | Service worker + cola de sincronización |
| Backend | NestJS (Express 5) | **12.x · proyecto ESM** | Estable desde ago-2026. Servidor Node persistente (Docker) en Railway. Validación nativa Standard Schema con Zod 4 |
| ORM | **Prisma 7** + `@prisma/adapter-pg` | **`prisma@^7` fijado** | ⚠️ Prisma 8 es *Release Candidate*; `npx prisma` sin `@7` instala la CLI v8 |
| BD | PostgreSQL | **18** (Railway, B14) | Local y CI: Docker `postgres:18` · extensiones `pg_trgm`, `unaccent` |
| Caché / rate-limit | Redis | Local y CI `redis:8` · Prod Redis 8.2 (plantilla de Railway) | Red privada sin TLS (`*.railway.internal`) |
| Email | **Mailtrap** (Email API) + React Email | latest | Desde B21: una cuenta de GafdaTec y un subdominio de envío verificado (SPF/DKIM/DMARC) para todas las academias; remitente `Academia X <academia-x@notificaciones.<dominio>>` (solo envío, sin buzón) y "Responder a" el correo de la academia (`MAIL_REPLY_TO`) · plan Basic (el gratis no alcanza: 150/día compartidos) |
| Archivos | **Railway Buckets** (S3, driver `s3` propio con SigV4, B14) | — | Bucket **privado** `student-photos`, URLs firmadas; backups en `db-backups` |
| QR | `qrcode` (SVG) · `@yudiel/react-qr-scanner` o `zxing` · Ed25519 (WebCrypto / `@noble/curves`) | latest | Cámara requiere HTTPS |
| Calidad | Biome 2, **Vitest** en todo el monorepo (api con `unplugin-swc` para decoradores), Playwright (e2e) | latest | Sin Jest, sin ESLint |
| Hosting | **Railway** (web, API, Postgres, Redis, cron, bucket) · Mailtrap | — | Costos asumidos por el cliente |

> Regla de versiones: en B1 el agente consulta `npm view <pkg> version` y fija versiones exactas. Prohibido beta/RC/canary.

---

## 3. Vista general

```mermaid
flowchart LR
  subgraph Clientes
    A[Admin local\nPWA escáner\nIndexedDB + cola offline]
    B[Admin sistema / general\nnavegador]
    C[Apoderado / Alumno\nportal web]
  end
  subgraph Railway
    W[web\nNext.js 16 + Service Worker]
    API[api\nNestJS 12]
    CR[cron\ncurl /cron/*]
    PG[(Postgres 17)]
    RD[(Redis 8)]
    ST[(Bucket S3 privado)]
  end
  RS[Mailtrap]

  A & B & C -->|HTTPS| W
  W -->|rewrite /api/* · red privada| API
  CR -->|CRON_SECRET| API
  API --> PG
  API --> RD
  API --> ST
  API -->|outbox tras el commit| RS
```

**Mismo origen**: `apps/web` reescribe `/api/:path*` → servicio `api` por la red privada de Railway (la API no tiene dominio público). Cookies `httpOnly` de primera parte, sin CORS, CSRF mitigado con `SameSite=Lax` + verificación de `Origin`.

---

## 4. Estructura del monorepo

Ruta local: `/home/aore/projects/academia-qr`

```
academia-qr/
├─ apps/
│  ├─ web/                    # Next.js 16
│  │  └─ src/
│  │     ├─ app/(auth)/ (admin)/admin/… (portal)/portal/… sw.ts ~offline/
│  │     ├─ components/       # ui/ (shadcn), shared/, feature/
│  │     ├─ lib/              # api-client, auth, query-keys, utils
│  │     ├─ offline/          # db (Dexie), sync-queue, roster, qr-verify
│  │     └─ proxy.ts
│  ├─ e2e/                    # @alq/e2e: Playwright contra el sistema real (F13)
│  ├─ landing/                # @alq/landing: web pública de la academia, export estático + Caddy (F14)
│  └─ api/                    # NestJS 12 (ESM)
│     └─ src/
│        ├─ main.ts
│        ├─ common/           # guards, decorators, interceptors, filters, pipes
│        ├─ infra/            # prisma, redis, mail, storage, config, logger
│        └─ modules/          # auth, users, sites, students, guardians, groups,
│                             # enrollments, qr, attendance, offline-sync, billing,
│                             # payments, notifications, search, reports, audit, cron, health
├─ packages/
│  ├─ database/               # @alq/database: schema, migrations, seed, cliente Prisma
│  ├─ shared/                 # @alq/shared: Zod, tipos, enums, permisos, fechas Lima, formato QR
│  ├─ email/                  # @alq/email: plantillas React Email (se crea en B11)
│  └─ config/                 # @alq/config: tsconfig base
├─ docker/                    # docker-compose.yml (local), init SQL, ops/ (imagen de cron y backup, B14)
├─ docs/                      # ARQUITECTURA.md, modules/*.md
├─ .agents/skills/            # skills para Kilo Code
├─ AGENTS.md · .kilocodeignore · biome.json · turbo.json · pnpm-workspace.yaml
```

---

## 5. Roles y permisos

| Recurso | SYSTEM_ADMIN | GENERAL_ADMIN | SITE_ADMIN | GUARDIAN | STUDENT |
|---|---|---|---|---|---|
| Locales (CRUD) | ✅ | 👁 todos | 👁 los suyos | — | — |
| Usuarios (CRUD) | ✅ | — | — | — | — |
| Alumnos | ✅ todos | 👁 todos (selector) | ✅ su local | 👁 sus hijos | 👁 él mismo |
| Apoderados | ✅ | 👁 | ✅ (vinculados a su local) | 👁/✏️ su perfil | — |
| Grupos / horarios / planes de cuota | ✅ | 👁 | ✅ su local | 👁 de sus hijos | 👁 el suyo |
| Asistencia (escanear / manual / corregir) | ✅ | 👁 | ✅ su local (también offline) | 👁 hijos | 👁 propia |
| Cuotas y pagos | ✅ | 👁 | ✅ su local (también offline) | 👁 hijos (fechas, vencimientos) | — |
| Cancelación de clases / créditos de recuperación | ✅ | 👁 | ✅ su local | 👁 créditos de sus hijos | 👁 propios |
| QR | ✅ rotar | 👁 | ✅ rotar (su local) | 👁 de sus hijos | 👁 propio |
| Búsqueda inteligente | ✅ todos | ✅ todos (lectura) | ✅ su local | — | — |
| Dispositivos offline | ✅ revocar | 👁 | 👁 los suyos | — | — |
| Notificaciones | ✅ | 👁 | ✅ su local | 👁 propias | 👁 propias |
| Auditoría | ✅ | 👁 | — | — | — |
| Carga masiva desde Excel (B15) | ✅ | — | — | — | — |
| Datos por anonimizar (F24) | 👁 | 👁 | — | — | — |

**Implementación (backend, B4):** guards globales en este orden: `OriginGuard` (CSRF) → `AuthGuard` (cookie `alq_at`; sesión y usuario se leen de Postgres en cada request) → `RateLimitGuard` (`@RateLimit`) → `ReadOnlyGuard` (GENERAL_ADMIN solo GET) → `PermissionGuard` (`@Permission(recurso, acción)` contra la matriz `PERMISSIONS` de `packages/shared/src/permissions.ts`; **sin decorador = 403**; acción `manage` = gestión solo staff de un recurso que las familias leen/escriben para sí mismas, B7) → `SiteScopeGuard` (`x-site-id` validado contra `user_sites`; un SITE_ADMIN con un solo local lo recibe automáticamente). Excepciones explícitas: `@Public()` y `@SelfService()` (la propia cuenta). Cada servicio recibe `AccessContext { userId, role, sessionId, allSites, siteIds[], activeSiteId, guardianId, studentId }` y **todos** los `where` de personal lo incluyen (`scopeWhere(ctx)`; `assertSiteAccess(ctx, siteId)` para ids del body), previniendo IDOR. Apoderado/alumno se filtran por propiedad (`guardianId`/`studentId`); `scopeWhere` los rechaza.

---

## 6. Modelo de datos

23 modelos (B10 agregó `class_cancellations` y `makeup_credits`). Detalle en `schema.prisma`.

```mermaid
erDiagram
  USER ||--o{ USER_SITE : administra
  SITE ||--o{ USER_SITE : tiene
  USER ||--o{ DEVICE : usa
  USER ||--o| GUARDIAN : "cuenta de"
  USER ||--o| STUDENT : "cuenta de"
  SITE ||--o{ STUDENT : inscribe
  STUDENT ||--o{ STUDENT_GUARDIAN : ""
  GUARDIAN ||--o{ STUDENT_GUARDIAN : ""
  SITE ||--o{ GROUP : ofrece
  GROUP ||--o{ GROUP_SCHEDULE : "horario semanal"
  SITE ||--o{ FEE_PLAN : define
  STUDENT ||--o{ ENROLLMENT : ""
  GROUP ||--o{ ENROLLMENT : ""
  FEE_PLAN ||--o{ ENROLLMENT : tarifa
  STUDENT ||--o{ ATTENDANCE : registra
  DEVICE ||--o{ ATTENDANCE : "captura offline"
  CHARGE ||--o{ ATTENDANCE : "consume clase"
  ENROLLMENT ||--o{ CHARGE : genera
  STUDENT ||--o{ PAYMENT : paga
  PAYMENT ||--o{ PAYMENT_ALLOCATION : ""
  CHARGE ||--o{ PAYMENT_ALLOCATION : ""
  GROUP ||--o{ CLASS_CANCELLATION : "sesión cancelada"
  CLASS_CANCELLATION ||--o{ MAKEUP_CREDIT : otorga
  STUDENT ||--o{ MAKEUP_CREDIT : tiene
  MAKEUP_CREDIT |o--o| ATTENDANCE : "se usa en"
  USER ||--o{ NOTIFICATION : recibe
  USER ||--o{ AUDIT_LOG : actor
```

| Dominio | Tablas | Notas |
|---|---|---|
| Identidad | `users`, `user_sites`, `sessions`, `password_reset_tokens`, `devices` | Alumno inicia sesión con su DNI; `devices` = celulares que trabajan offline |
| Locales | `sites`, `sequences` | Nombre, ubicación completa (dirección, referencia, distrito, provincia, departamento, lat/long, link de Maps) y configuración |
| Personas | `students`, `guardians`, `student_guardians` | Apoderado N:M alumno, no atado a un local |
| Horarios | `groups`, `group_schedules`, `fee_plans`, `enrollments` | Horario del alumno = sus matrículas activas |
| Asistencia | `attendances` | `UNIQUE(student, group, session_date)` + `client_ref` único (offline) |
| Cobros | `charges`, `payments`, `payment_allocations` | Mensualidad anclada a la matrícula + cargos manuales (§7.3) |
| Recuperaciones (B10) | `class_cancellations`, `makeup_credits` | Clase cancelada por la academia ⇒ crédito por alumno, se consume con una asistencia |
| Comunicación | `notifications`, `email_outbox` | Outbox idempotente |
| Auditoría | `audit_logs` | Append-only |

Convenciones: PK `uuid(7)`, `timestamptz` UTC, fechas de negocio `date` en `America/Lima`, dinero `numeric(10,2)` PEN, `snake_case`, soft-delete en datos maestros.

**Migraciones (B2)** — `packages/database/prisma/migrations/`:

| Migración | Contenido |
|---|---|
| `20261106000000_extensions` | Esquema `extensions` con `pg_trgm` y `unaccent` · `public.f_unaccent()` IMMUTABLE con `search_path` fijo · añade `extensions` al `search_path` de la BD si falta |
| `20261106000100_init` | Generada por Prisma desde `schema.prisma` (tablas, enums, FKs, índices; incluye GIN trigram de DNI y celular con `extensions.gin_trgm_ops`) |
| `20261106000200_search_integrity_security` | Lo que Prisma no expresa: índices GIN por expresión para nombre completo, índice único parcial (1 matrícula ACTIVA por alumno+grupo), CHECKs (DNI 8 dígitos, email en minúsculas, celular, montos, anulación de pagos…), trigger append-only de `audit_logs`, RLS en todas las tablas y `REVOKE` a `anon`/`authenticated` (solo si esos roles existen) |
| `20261107000000_database_timezone_utc` | `ALTER DATABASE ... SET timezone = 'UTC'` (B4) |
| `20261108000000_b5_site_checks` | CHECKs de formato de código de sitios, par de coordenadas, rangos de lat/lon y rangos de configuración (B5) |
| `20261109000000_b6_people_checks` | Índice único parcial (un apoderado principal por alumno), CHECKs de formato de documento normalizado, fecha de nacimiento ≥ 1950 y `photo_path` = clave de objeto `students/<id>/<uuid>.(jpg|png|webp)` (B6) |
| `20261110000000_b7_groups_enrollments` | Único parcial de matrícula abierta (ACTIVE/PAUSED) por alumno+grupo (reemplaza al de B2), CHECKs de coherencia de planes con su modo de cobro, moneda PEN y topes, duración de horarios 15 min–6 h, rangos de grupos, `ENDED` ⇔ `end_date` y descuento con motivo y plan (B7) |
| `20261112000000_b10_billing` | Enums (`CHARGE_WAIVED`, `CLASS_CANCELLED`) · `sites.makeup_credit_days` · `fee_plans.cycle_days` sin default y nulo en `ENROLLMENT_CYCLE` · `enrollments.discount_percent`, `billing_anchor_date` (trigger: por defecto la fecha de inicio) y `billing_periods_issued` · `charges` con creador y condonación · tablas `class_cancellations` y `makeup_credits` (RLS) · CHECKs: un solo tipo de descuento con motivo, estado del cargo coherente con lo pagado, condonación con motivo, moneda y tope de pagos · trigger `payment_allocations_guard` (mismo alumno, nunca más que el pago) · único parcial de cancelación viva por grupo/día/franja (B10) |
| `20261111000000_b8_attendance_checks` | CHECK de rango de `qr_version` (1–999 999 999), registro MANUAL con nota obligatoria y trigger `attendances_identity_immutable` (alumno, local, grupo, fecha, método, `client_ref` y hora de ingreso no cambian; las correcciones solo tocan estado y nota) (B8) |

Reglas verificadas en B2 (motor de Prisma 7.10.1):

- Prisma **ignora** al comparar: índices por expresión, únicos parciales, CHECKs, triggers y RLS → van en SQL crudo sin causar drift.
- Prisma **sí borraría** índices GIN de columna no declarados → se declaran en `schema.prisma` con `ops: raw("gin_trgm_ops")`; Prisma introspecciona la clase de operador sin esquema, por eso el SQL la califica (`extensions.gin_trgm_ops`).
- Toda migración nueva que cree tablas debe activar RLS (lo exige `test/security.int.spec.ts`).
- Búsqueda: `public.f_unaccent(lower(first_name || ' ' || last_name)) OPERATOR(extensions.%) public.f_unaccent(lower($1))`, orden por `extensions.similarity(...)`.

Comprobación de drift: `pnpm --filter @alq/database db:drift` (`prisma migrate diff --from-config-datasource --to-schema … --script --exit-code`) debe imprimir `-- This is an empty migration.`; corre en CI tras `migrate deploy`. Ojo: la CLI de Prisma puede salir con código 0 ante errores del motor, por eso `verify-b2.sh` y el CI exigen además el texto de éxito.

---

## 7. Flujos clave

### 7.1 QR firmado (Ed25519)

- Contenido: `ALQR1.<studentId base64url 22c>.<qrVersion>.<firma Ed25519 base64url 86c>` (~115 caracteres, QR de baja densidad, fácil de leer).
- Firma = `Ed25519(QR_SIGNING_PRIVATE_KEY, "ALQR1.<studentId>.<qrVersion>")`. La **clave privada** solo está en la API; la **clave pública** va al frontend (`NEXT_PUBLIC_QR_PUBLIC_KEY`), así el escáner valida QRs **sin Internet** y nadie puede falsificarlos.
- Verificación en navegador: WebCrypto Ed25519 (Chrome 137+, Safari 17+, Firefox 129+) con fallback `@noble/curves`.
- Sin DNI ni nombre en el QR. **Rotar** = `qrVersion++` (el roster offline lleva la versión vigente).
- Al escanear se muestra **foto + nombre** para verificación visual.

### 7.2 Toma de asistencia (online)

```mermaid
sequenceDiagram
  participant Adm as Admin local (PWA)
  participant API as NestJS
  participant R as Redis
  participant DB as Postgres
  participant RS as Mailtrap
  Adm->>Adm: verificar firma Ed25519 localmente (feedback inmediato)
  Adm->>API: POST /api/v1/attendance/scan {qr, clientRef, capturedAt}
  API->>API: verificar firma + rate limit
  API->>R: SET NX lock:scan:{studentId} 10s
  API->>DB: alumno activo, del local, qrVersion vigente, horario HOY en ventana
  API->>DB: ¿cuotas vencidas? (caché Redis)
  API->>DB: TX: INSERT attendance (idempotente) + outbox (1 por alumno y día) + notificaciones
  API-->>Adm: {alumno, foto, PRESENT|LATE|ALREADY, alertaDeuda?}
  API--)RS: tras el commit: enviar outbox (sweeper reintenta)
```

- **Ventana válida**: desde `start_time − checkInOpensMinutesBefore` hasta `end_time`; después de `start_time + lateToleranceMinutes` ⇒ `LATE`.
- Sin clase hoy ⇒ "No tiene clase en este horario" + opción de **registro manual** (auditado) o de **recuperación** si el alumno tiene créditos (B10, §7.3).
- **Deuda = solo alerta, nunca bloquea.** Se informa: (a) al admin en la pantalla del escáner (banner ámbar), (b) al apoderado: el email de asistencia incluye un aviso de cuota pendiente + notificación in-app. Se guarda `hadOverdueDebt`.
- **Email de asistencia** (B11, decisión 17): **uno por alumno y día** (la primera asistencia del día; otro grupo ese día no envía otro) **al apoderado principal** con `receivesNotifications` (o el vínculo más antiguo); configurable por local con `sendAttendanceEmails`. La notificación in-app llega a cada apoderado con cuenta.
- **Implementado en B8:** el anti doble-escaneo es un `pg_advisory_xact_lock` por alumno (no Redis) + `UNIQUE(student, group, session_date)` + `client_ref` único; si dos franjas están abiertas (grupos seguidos) se registra la primera sin asistencia. Una matrícula PAUSED no tiene clase. Los escaneos QR no se auditan (la fila guarda quién y con qué dispositivo); los registros manuales y las correcciones sí. Sin clase ⇒ `409 NO_CLASS_NOW` con el alumno y sus franjas de hoy para ofrecer el registro manual. El consumo de clases por paquete (`chargeId`) no se usa: la academia cobra mensualidad (§7.3).

### 7.3 Cuotas y pagos (regla confirmada por el cliente, 09-nov-2026)

**Mensualidad** (modo `ENROLLMENT_CYCLE`, el que usa la academia):

- El período es **un mes calendario anclado al día de inicio de la matrícula**: inicio 15/11 → cubre hasta el 15/12, que es la fecha del siguiente pago. Fin de mes con ajuste y sin perder el ancla: inicio 31/01 → 28/02 (29 en bisiesto) → 31/03.
- Cada período genera un **cargo** con vencimiento = inicio del período; el primero se emite al crear la matrícula (se paga al inscribirse).
- **Pagar con atraso no mueve el ciclo**: vencía el 15/12, paga el 20/12 → la siguiente vence el 15/01.
- **Monto fijo** del plan con **descuento por alumno** en la matrícula: porcentaje (20 %, 50 % media beca) o monto en soles, siempre con motivo. El cargo guarda base, descuento y neto (foto del cálculo): cambiar el plan o el descuento solo afecta los cargos que se emitan después.
- **Las faltas del alumno no se recuperan** ni rebajan la cuota.
- **Clases canceladas por la academia** (mal clima u otro motivo): el staff registra la cancelación (grupo, fecha, franja, motivo) y cada alumno con matrícula ACTIVE en esa sesión recibe un **crédito de recuperación** para asistir a otra clase del mismo local; la fecha de pago no cambia. La recuperación se registra desde el escáner (el `409 NO_CLASS_NOW` informa los créditos disponibles) o como registro manual, y consume el crédito (auditado). Revertir la cancelación anula los créditos no usados.
- Matrícula **PAUSED**: no se emiten cargos de períodos que empiezan mientras está pausada; al reanudar sigue el mismo ancla. Matrícula **ENDED**: no se emiten más; los pendientes se cobran o se **condonan** con motivo (auditado).
- **Pago adelantado** de N meses: se emiten los cargos de los N períodos siguientes y se les asigna el pago (ej. 3 × S/ 170 = S/ 510, inicio 04/10 → al día hasta 04/01).
- **Cargos manuales**: matrícula, uniforme u otro concepto, con descripción, monto y vencimiento.
- `CALENDAR_MONTH` (día fijo del mes) se mantiene; `SESSION_PACKAGE` queda en el esquema sin generación automática en v1 (la academia no lo usa).

**Estados** (fecha Lima): al día · **por vencer** (vence en los próximos 7 días) · **vencido**: `status IN (PENDING, PARTIALLY_PAID) AND due_date + paymentGraceDays < hoy` (`paymentGraceDays` por local). Deuda = solo alerta (§7.2).

**Generación**: cron diario 00:05 Lima (`POST /cron/billing`, `CRON_SECRET`) emite los cargos de los períodos que empiezan en los próximos 7 días; idempotente por único `(enrollment_id, period_start)`; reintentar el cron nunca duplica.

**Pagos**: método (efectivo, Yape, Plin, transferencia, tarjeta, otro), recibo correlativo por local (`LIM-01-000123`, tabla `sequences`), asignación a los cargos más antiguos primero (o explícita), pagos parciales, **saldo a favor** que se aplica solo al siguiente cargo emitido, invalida la caché `debt:{studentId}`, recibo por correo (B11: apagado por defecto, decisión 17). **Anulación** con motivo y auditoría; nunca se borra. **Offline**: comando `PAYMENT` en `/offline/sync` con recibo provisional `P-<dispositivo>-<n>`; número definitivo al sincronizar; un pago offline sobre un cargo ya pagado queda como saldo a favor para revisión.

Comprobantes electrónicos SUNAT: fuera de alcance v1.

**Implementado en B10 (API):** `billing.db.ts` concentra las reglas: `lockBilling` (advisory lock por alumno; orden de bloqueos: fila del alumno → billing → matrícula → cargos), `issuePeriods` (período k desde `billing_anchor_date`, contador `billing_periods_issued` que solo avanza, monto del plan y descuento vigentes al emitir, se omite un neto 0), `settle` (dinero sin asignar de pagos VALID, el pago nuevo primero, hacia los cargos elegidos y luego por vencimiento) y `refreshCharges` (recalcula `amount_paid`/estado desde las asignaciones de pagos VALID). Se emite al matricular (hasta el horizonte), al cambiar plan/descuento o reanudar, con `advancePeriods` y en el cron. Reanudar con períodos que empezaron en pausa (o poner el primer plan con el ancla ya pasada) reinicia el ciclo ese día. `discountPercent` excluye `discountAmount` (enviar uno pone el otro en 0). Recuperaciones: créditos para matrículas ACTIVE con inicio ≤ la fecha; una cancelación de día completo excluye las de franja y viceversa; el crédito vence `makeupCreditDays` después de la fecha (o de hoy si es posterior), se usa en cualquier grupo ACTIVE del mismo local en o después de la sesión cancelada, solo como PRESENT/LATE; revocar no toca los créditos usados. Offline: `PAYMENT` (fecha de pago = captura corregida) y `ATTENDANCE_MANUAL` con `makeupCreditId` (`MAKEUP_CREDIT_UNAVAILABLE` = conflicto). Detalle: `docs/modules/b10-billing.md`.

### 7.4 Notificaciones

| Evento | In-app | Email (B11, decisión 17) |
|---|---|---|
| Asistencia registrada | ✅ apoderados con cuenta | ✅ **1 por alumno y día al apoderado principal** (incluye aviso de deuda si la hay) |
| Cuota por vencer (N días = `dueSoonReminderDays`) | ✅ apoderados + resumen al admin local | ⏸ apagado |
| Cuota vencida | ✅ apoderados (1 vez + cada 7 días) + resumen al admin local | ⏸ apagado |
| Pago recibido | ✅ | ⏸ apagado (plantilla lista: `PAYMENT_RECEIPT`) |
| Clase cancelada por la academia | ✅ apoderados | ⏸ apagado (plantilla lista: `CLASS_CANCELLED`) |
| Reset de contraseña | — | ✅ |
| Sincronización offline con conflictos | ✅ admin del dispositivo | — |

"Apagado" = la plantilla no está en `EMAIL_ENABLED_TEMPLATES` (por defecto `ATTENDANCE_CONFIRMATION,PASSWORD_RESET`; `NONE` = ningún correo): no se escribe en el outbox; la notificación in-app sí. Los correos van al apoderado principal; "Recibir correos" (`notifyByEmail`) queda para comunicados generales futuros.

**Outbox**: `email_outbox` se inserta en la misma transacción → la API lo envía tras el commit en segundo plano y cada 30 s (mismo proceso, `MAIL_AUTO_DISPATCH`) → sweeper `POST /cron/email` cada minuto. Reclamo con `FOR UPDATE SKIP LOCKED` (varias instancias nunca envían el mismo correo), lease de 2 min, reintentos con espera 1/5/15/60 min hasta 5 intentos (`FAILED`); 400/422 del proveedor o payload inválido = `FAILED` sin reintento. Mailtrap no tiene clave de idempotencia: un timeout tras enviar es la única ventana de duplicado. `MailProvider` = `mailtrap` (prod) | `mailtrap-sandbox` | `log` (dev/tests).

**Implementado en B11 (API):** `infra/mail/*` (proveedores, `MailDispatcher`, `MailService` con `isEnabled`/`kick`), `@alq/email` (plantillas React Email), `modules/notifications/*` (`/notifications`, `/email-outbox`, `/cron/email|reminders|maintenance`), `people/notice-recipients.ts` (destinatarios). Detalle: `docs/modules/b11-notifications.md`.

### 7.5 Autenticación

- Login con `username` + contraseña (argon2id), bloqueo de 15 min tras 5 fallos seguidos, rate-limit en Redis (20 intentos/15 min por IP). Respuesta **genérica** `INVALID_CREDENTIALS` (no revela si el usuario existe o está bloqueado) con verificación argon2 ficticia para igualar tiempos.
- Access JWT HS256 15 min (cookie `alq_at`, `Path=/api`) + refresh opaco 7 días (cookie `alq_rt`, `Path=/api/v1/auth`, solo se guarda su SHA-256) con rotación y detección de reutilización por familia (gracia de 15 s para pestañas paralelas); cookies `httpOnly; SameSite=Lax`, `Secure` con https. Máx. 10 sesiones vivas por usuario.
- `mustChangePassword` bloquea todo salvo `@SelfService` (`/me`, cambio de contraseña, logout). Cambio de contraseña revoca las demás sesiones.
- Recuperación por email (token 30 min, un solo uso; el email se encola en `email_outbox` y lo envía B11). Siempre responde 202. El reset revoca todas las sesiones y desbloquea la cuenta.
- CSRF: `SameSite=Lax` + `OriginGuard` (métodos no seguros con `Origin` ajeno o `Sec-Fetch-Site: cross-site` → 403).
- Endpoints: `POST /auth/login|refresh|logout`, `GET /me`, `POST /auth/password/change|forgot|reset`.
- **Offline**: la PWA mantiene la sesión local del último usuario autenticado en ese dispositivo (72 h para quien toma asistencia; 30 días para apoderados y alumnos, y solo para mostrar su QR guardado — F9); al reconectar renueva tokens. Si el refresh expiró, pide login y la cola pendiente se conserva y solo la puede sincronizar **el mismo usuario**.

### 7.6 Modo sin Internet (offline-first)

**Alcance v1:**

| Función | Offline | Comentario |
|---|---|---|
| Escanear QR y registrar asistencia | ✅ | Validación de firma local + roster local |
| Asistencia manual | ✅ | |
| Registrar pagos | ✅ | Recibo **provisional** `P-<dispositivo>-<n>`; número definitivo al sincronizar |
| Consultar alumnos, horarios, deuda, buscar | ✅ lectura | Desde la última copia local |
| Mostrar el QR del alumno (portal de familias) | ✅ | Copia de la imagen del QR en el celular de la familia (F9); se renueva al conectarse |
| Crear/editar alumnos, apoderados, grupos, usuarios, locales | ❌ | Requiere conexión (evita conflictos de datos maestros); la UI muestra aviso |
| Emails | ⏳ | Se envían cuando la asistencia/pago llega al servidor |

**Componentes:**

1. **Service worker (Serwist)**: precache del *app shell* de `/admin/escaner`, `/admin/sincronizacion` (F7; los cobros sin conexión de F8 se hacen desde el escáner, sin pantallas nuevas en el precache), de `/portal` y `/portal/qr` (F9: QR de la familia sin conexión) y página `~offline`.
2. **Registro de dispositivo**: al iniciar sesión, la PWA genera un `deviceId` (UUID v7) y lo registra (`devices`). Un admin puede **revocarlo** (celular perdido): sus lotes pendientes se rechazan.
3. **Roster local** (IndexedDB/Dexie): `GET /api/v1/offline/roster?deviceId&since=` (local activo por `x-site-id`) devuelve **deltas** (cambios desde la última sincronización + ids eliminados) con datos mínimos: id, nombre, foto miniatura (opcional), `qrVersion`, grupos y horarios, estado de deuda, próximos vencimientos. Se refresca al abrir la app con conexión y cada 15 min. Se borra al cerrar sesión.
4. **Cola de operaciones** (IndexedDB): cada acción offline se guarda como comando `{clientRef (UUID v7), type, payload, capturedAt, deviceId, userId}`. Las acciones online usan **el mismo camino** (cola → envío inmediato), así no hay dos lógicas.
5. **Sincronización**: al detectar conexión (`online` + reintento periódico; Background Sync no se usa en v1: la cola se envía con la app abierta), `POST /api/v1/offline/sync` envía lotes de hasta 100 comandos con `deviceNow`.
6. **Servidor (idempotente)**:
   - `clientRef` único ⇒ reenviar un lote nunca duplica.
   - Corrige reloj del celular: `skew = serverNow − deviceNow`; `capturedAt` ajustado.
   - Recalcula todo con reglas del servidor (horario, tardanza, deuda); no confía en lo calculado en el celular.
   - Rechaza capturas con más de `OFFLINE_MAX_AGE_HOURS` (72 h por defecto) o de dispositivos revocados.
   - Respuesta por comando: `applied | duplicate | conflict | rejected` + motivo. La UI muestra un resumen ("15 asistencias sincronizadas, 1 conflicto") y la bandeja de conflictos.
   - Asistencias sincronizadas generan sus emails (con la hora real de llegada) y se auditan (`OFFLINE_SYNC`).
7. **Indicadores de UI**: chip "Sin conexión / Sincronizando (n) / Al día", y advertencia si la copia local tiene más de 24 h.

**Conflictos típicos:** mismo alumno escaneado en dos celulares sin conexión → se queda el primero (`duplicate`); pago offline sobre un cargo ya pagado online → el pago queda como saldo a favor del alumno para revisión del admin.

**Implementado en B9 (API):** clasificación — `duplicate` = mismo `clientRef` o el alumno ya tiene asistencia en ese grupo y día; `conflict` = `QR_REVOKED`, `STUDENT_NOT_ACTIVE`, `NO_CLASS_NOW`, `NOT_ENROLLED` (bandeja de conflictos; el admin decide con un registro manual); `rejected` = inválido, firma falsa, alumno de otro local, captura muy antigua o futura. Un comando malformado no bloquea la cola. Un QR rotado **después** de la captura se acepta (era válido al leerlo). Una matrícula cerrada el mismo día o después de la captura sigue contando; el estado del alumno y las pausas se leen al sincronizar. Una entrada `OFFLINE_SYNC` por lote (conteos e ids, sin datos personales). El roster lleva el documento del alumno para la búsqueda offline (§7.7), nunca datos de apoderados. Detalle: `docs/modules/b9-offline-sync.md`.

### 7.7 Búsqueda inteligente (dashboard)

- Una caja de búsqueda en el dashboard y en la barra superior (atajo `Ctrl/⌘ + K`).
- Busca **alumnos y apoderados** por nombre (sin importar tildes ni pequeños errores: "jose cardenas" encuentra "José Cárdenas"), DNI, celular o email.
- **Filtros**: local (según rol), grupo/categoría, día de clase, estado de pago (al día / por vencer / vencido), estado del alumno.
- **Resultado de alumno**: foto, grupo, **horario**, apoderados, **próxima fecha de pago, vencimientos**, deuda, última asistencia, acceso a su ficha.
- **Resultado de apoderado**: contacto y la lista de sus hijos con los mismos datos.
- Backend: `GET /api/v1/search?q&type&siteId&groupId&weekday&paymentStatus&page` con `pg_trgm` + `unaccent` (índices §6), respetando `AccessContext`; debounce 250 ms en el cliente.
- Offline: búsqueda sobre el roster local (nombre/DNI).
- **Implementado en B12** (`GET /search?q&kind&status&limit`, alcance con `x-site-id`): nombre sin tildes y con errores de tipeo, DNI (exacto primero, luego prefijo), celular y correo del apoderado (solo si `q` tiene `@`); resultado con grupo(s) · local o los hijos del apoderado, activo y alerta de deuda. Los filtros por grupo, día y estado de pago y el detalle extendido (horario, próxima fecha de pago) quedan en la ficha y en los reportes. Detalle: `docs/modules/b12-search-reports.md`.

---

## 8. API (REST)

- Núcleo (B3): `src/infra/http/configure-app.ts` aplica el pipeline HTTP (logger, helmet, body parser JSON 1 MB, prefijo, Swagger en dev) tanto en `main.ts` como en las pruebas e2e. Errores: `AppException(status, code)` → `application/problem+json` `{type: urn:alq:problem:<code>, title, status, detail?, instance, code, requestId, errors?}`. Salud: `GET /health` (vida) y `GET /health/ready` (200 `ok`/`degraded`, 503 `DATABASE_UNAVAILABLE`).
- `/api/v1`, JSON, validación Zod 4 con el Standard Schema nativo de NestJS 12 (`@Body({ schema })`, `StandardSchemaValidationPipe`) usando los schemas de `packages/shared`, errores RFC 9457 con `code` estable, paginación `page/pageSize`, Swagger solo en desarrollo.
- Autorización (B4): toda ruta declara `@Public()`, `@SelfService()` o `@Permission(recurso, acción)`; si no, 403. Auditoría: `GET /audit-logs` (SYSTEM/GENERAL). Dispositivos: `POST /devices` (registro idempotente del propio celular), `GET /devices`, `POST /devices/:id/revoke` (SYSTEM).
- Locales y usuarios (B5): `GET/POST /sites`, `GET/PATCH/DELETE /sites/:id`, `POST /sites/:id/restore` · `GET/POST /users`, `GET/PATCH/DELETE /users/:id`, `POST /users/:id/restore|reset-password|unlock` (detalle en `docs/modules/b5-sites-users.md`).
- Alumnos y apoderados (B6): `GET/POST /students`, `GET/PATCH/DELETE /students/:id`, `POST /students/:id/restore`, `POST /students/:id/guardians`, `PATCH/DELETE /students/:id/guardians/:guardianId`, `PUT/DELETE /students/:id/photo`, `GET /students/:id/photo-url`, `POST /students/:id/account`, `POST /students/:id/account/reset-password`, `PATCH /students/:id/account` · `GET /guardians`, `GET /guardians/lookup`, `GET/PATCH /guardians/me`, `GET/PATCH/DELETE /guardians/:id`, `POST /guardians/:id/restore`, `POST /guardians/:id/account[/reset-password]`, `PATCH /guardians/:id/account` (detalle en `docs/modules/b6-students-guardians.md`).
- Grupos, horarios, planes y matrículas (B7): `GET/POST /groups`, `GET/PATCH/DELETE /groups/:id`, `POST /groups/:id/restore`, `POST /groups/:id/schedules`, `PATCH/DELETE /groups/:id/schedules/:scheduleId` · `GET/POST /fee-plans`, `GET/PATCH /fee-plans/:id` · `GET/POST /enrollments`, `GET/PATCH /enrollments/:id`, `POST /enrollments/:id/end` · `GET /students/:id/schedule` (detalle en `docs/modules/b7-groups-enrollments.md`).
- Offline (B9): `GET /offline/roster`, `POST /offline/sync` (detalle en `docs/modules/b9-offline-sync.md`).
- Notificaciones y correo (B11): `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all` (propias, `@SelfService`) · `GET /email-outbox`, `GET /email-outbox/stats`, `POST /email-outbox/:id/retry` (SYSTEM_ADMIN) · `POST /cron/email|reminders|maintenance` (`Authorization: Bearer CRON_SECRET`) (detalle en `docs/modules/b11-notifications.md`).
- Búsqueda, dashboard y reportes (B12): `GET /search`, `GET /dashboard?date` · `GET /reports/students|attendance|payments|overdue?format=csv|xlsx` (descarga con auditoría `EXPORT`) (detalle en `docs/modules/b12-search-reports.md`).
- Cobros y recuperaciones (B10): `GET/POST /charges`, `GET /charges/:id`, `POST /charges/:id/waive` · `GET/POST /payments` (201 nuevo, 200 si el `clientRef` ya existía), `GET /payments/:id`, `POST /payments/:id/void` · `GET /students/:id/billing` · `POST /cron/billing` (`Authorization: Bearer CRON_SECRET`) · `GET/POST /class-cancellations`, `POST /class-cancellations/:id/revoke` · `GET /students/:id/makeup-credits` (detalle en `docs/modules/b10-billing.md`).
- QR y asistencia (B8): `GET /students/:id/qr`, `POST /students/:id/qr/rotate`, `GET /qr/public-key` · `POST /attendance/scan`, `POST /attendance`, `GET /attendance`, `GET /attendance/session`, `GET/PATCH /attendance/:id` · `GET /students/:id/attendance` (detalle en `docs/modules/b8-qr-attendance.md`).
- Onboarding (B23): `GET /onboarding/me`, `PUT /onboarding/tours/:key`, `POST /onboarding/reset|dismiss-all` (propios, `@SelfService`) (detalle en `docs/modules/b23-onboarding.md`).
- Recursos: `auth`, `me`, `sites`, `users`, `devices`, `students`, `guardians`, `groups` (+ `schedules`), `fee-plans`, `enrollments`, `students/:id/qr` (+ `rotate`), `attendance/scan`, `attendance`, `offline/roster`, `offline/sync`, `charges` (+ `waive`), `payments` (+ `void`), `class-cancellations`, `makeup-credits`, `notifications`, `search`, `reports/*` (CSV/XLSX), `audit-logs`, `cron/*` (`CRON_SECRET`), `health`.

---

## 9. Frontend

**Admin** (`/admin`): dashboard (asistencias de hoy, morosos, ingresos del mes, **búsqueda inteligente** con filtros), selector de local, alumnos, apoderados, grupos y horarios, **escáner** (pantalla completa, funciona offline), asistencia, cuotas y pagos, cancelación de clases, dispositivos, notificaciones, reportes, locales (con mapa/link de ubicación) y usuarios (solo SYSTEM), auditoría, configuración.

**Portal** (`/portal`): apoderado → por hijo: QR, horario, asistencias (calendario), próxima fecha de pago, vencimientos y créditos de recuperación. Alumno → QR (pantalla completa + brillo), horario, asistencias.

UI: mobile-first, azul marino y blanco con **modo oscuro** (F12), WCAG 2.2 AA, estados vacío/carga/error/offline en cada vista, español (Perú). Colores solo con los tokens semánticos de `globals.css` (nunca `bg-white` ni `text-navy-*` en pantallas).

**Implementado en F1:** rutas en español (`/ingresar`, `/olvide-contrasena`, `/restablecer-contrasena`, `/cambiar-contrasena`, `/admin`, `/portal`); staff (SYSTEM/GENERAL/SITE_ADMIN) → `/admin`, apoderado y alumno → `/portal`; un usuario en el área ajena se redirige a la suya. Toda llamada a la API pasa por `apiFetch` (nunca `fetch` directo) y todo `useQuery` usa `lib/query-keys.ts`. Un 401 final o un 403 `PASSWORD_CHANGE_REQUIRED` en cualquier petición invalida `me` y el `AuthGate` redirige. Los formularios usan esquemas con mensajes en español (`lib/validation/auth-forms.ts`) probados contra los esquemas compartidos de la API. Detalle: `docs/modules/f1-web-foundation.md`.

**Implementado en B12 (web):** `lib/search/search-api.ts` y `lib/dashboard/dashboard-api.ts` llaman a `GET /search` y `GET /dashboard` con `apiFetch` (tipos de `@alq/shared`); se borraron `lib/mocks`, el aviso "Datos de ejemplo" y `lib/data-source.ts`. Las pantallas de reportes son F11.

**Implementado en F11:** `/admin/reportes` (cuatro tarjetas con filtros y descarga Excel/CSV por `apiDownload`, alcance del selector de local) y `/admin/auditoria` (lista filtrable de `GET /audit-logs` y diálogo "Ver cambios" con antes/después en texto). Detalle: `docs/modules/f11-reports-audit.md`.

**Implementado en F18:** `lib/layout/*` (`media-query.ts`: `useMediaQuery`, `useScreenWidth`; `sidebar.ts`: barra plegable; `page-size.ts`: filas por página), `components/pagination.tsx` (rango y selector), `components/shell/{admin-shell,sidebar-nav}.tsx`, `alumnos/ficha/student-sections.tsx` (distribución por ancho) y `test/viewport.ts` (`matchMedia` falso). Detalle: `docs/modules/f18-wide-screens.md`.

**Implementado en F17:** `app/(admin)/admin/carga-masiva/*` (pasos subir, revisar y resultado, historial), `lib/imports/*` (`imports-api.ts`: el Excel viaja como cuerpo crudo con el tipo de Excel y sin `x-site-id`; `import-file.ts`: chequeos previos y textos de `IMPORT_FILE_INVALID`; `issues.ts`: filtros y CSV), `consent-notice.tsx` en el inicio y el filtro de autorización en Apoderados. Detalle: `docs/modules/f17-imports-screen.md`.

**Implementado en F19:** `lib/layout/list-params.ts` (`useListParams` con `enumParam`/`flagParam`/`dateParam`/`idParam`, `useClampPage`, `useSessionText` para el buscador, `useListHref` para los enlaces de regreso de las fichas) en todas las listas del panel y en Notificaciones; `components/ui/dialog.tsx` (`size="xl"`, alto 85 %); `portal/alumno/child-sections.tsx` (distribución de la ficha del hijo por ancho) y `components/shell/portal-shell.tsx` (ancho en PC); `test/list-state.ts` (limpia URL y `sessionStorage` entre pruebas). Detalle: `docs/modules/f19-wide-screens-2.md`.

**Implementado en F13:** `lib/pwa/*` (`brand-art.tsx`: ícono y pantalla de arranque dibujados con `next/og`; `assets.ts`: lista única de PNG; `start.ts`: `appStartPath`), `app/pwa/[asset]/route.tsx` (PNG estáticos), `app/apple-icon.tsx`, `app/inicio/page.tsx`, `components/pwa/update-notice.tsx` (montado en `providers.tsx`), metadatos de iPhone en `app/layout.tsx`; pruebas e2e en `apps/e2e`. Detalle: `docs/modules/f13-e2e-pwa.md`.

**Implementado en F12:** `lib/theme/*` (`theme.ts`: preferencia, `THEME_SCRIPT` y `watchTheme`; `use-theme.ts`: `useThemePreference` y `ThemeSync`; `contrast.ts` + pruebas de contraste de los tokens), tokens claro/oscuro y utilidades `on-navy` / `theme-light` en `globals.css`, selector de tema en `components/shell/user-menu.tsx`, `components/ui/menu.ts`. Detalle: `docs/modules/f12-a11y-dark-mode.md`.

**Implementado en F2:** layout admin con barra lateral por rol (`lib/navigation/admin-nav.ts`, filtrada con `can()` de `@alq/shared`), selector de local (`lib/site/*`: `null` = todos los locales del alcance, sin cabecera), campana y página de notificaciones, dashboard con búsqueda inteligente. Mientras B11/B12 no existan, `lib/{search,dashboard,notifications}/*-api.ts` usan `lib/mocks` (respuestas con `source: 'demo'`, aviso "Datos de ejemplo"); al conectar la API se cambia una llamada por hook y se borra `lib/mocks`. Detalle: `docs/modules/f2-admin-shell.md`.

**Implementado en F3:** `/admin/locales` y `/admin/usuarios` (B5) con diálogos Radix (`components/ui/dialog.tsx`), formularios en `lib/{sites,users}/*-form.ts` y hooks en `lib/{sites,users}/*-api.ts`. Locales y usuarios son datos de administración: nunca viajan con `x-site-id`. Detalle: `docs/modules/f3-sites-users.md`.

**Implementado en F4:** `/admin/alumnos` y `/admin/apoderados` (B6) con fichas en `.../ficha?id=` (páginas estáticas, id leído con `useSearchParams` dentro de `Suspense`). Las listas van con el local activo; las fichas y sus cambios, sin `x-site-id`; el alta envía el local en el cuerpo. Formularios en `lib/people/*-form.ts` (+ `guardian-entry.ts`, búsqueda por documento antes de vincular), hooks en `lib/people/*-api.ts`, foto en `lib/people/photo.ts`. Los apoderados se crean solo junto con un alumno. Detalle: `docs/modules/f4-students-guardians.md`.

**Implementado en F5:** `/admin/grupos` (+ `ficha?id=`) y `/admin/planes` (B7/B10). Las listas van con el local activo; la ficha del grupo, sus matrículas y la sección de matrículas de la ficha del alumno, sin `x-site-id`; los selectores de grupo y plan al matricular usan el local del alumno. Formularios en `lib/catalog/*-form.ts`, hooks en `lib/catalog/*-api.ts`, acciones de matrícula compartidas en `components/catalog/*`. Cambiar de grupo = finalizar + matrícula nueva. Detalle: `docs/modules/f5-groups-enrollments.md`.

**Implementado en F9:** `lib/portal/*` (hooks sin `x-site-id`: hijos, QR con copia en el celular, mes de asistencias, perfil), `components/shell/portal-shell.tsx` (barra superior, secciones Inicio / Código QR / Mi perfil, aviso sin conexión) y `app/(portal)/portal/**` (`portal-home`, `alumno/*`, `qr/*`, `perfil/*`). Solo lectura salvo `PATCH /guardians/me`; los pagos se piden únicamente para el rol GUARDIAN. Detalle: `docs/modules/f9-portal.md`.

**Implementado en F10:** `lib/notifications/*` (tipos de `@alq/shared`, hooks con un `NotificationScope` — `admin` con el local activo o `portal` sin cabecera —, destinos en `links.ts`), `components/notifications/notifications-list.tsx` (lista compartida por `/admin/notificaciones` y `/portal/notificaciones`), `components/shell/notifications-bell.tsx` (`NotificationsBell` y `PortalNotificationsBell`), `lib/email-outbox/*` y `app/(admin)/admin/correos/*`. Las notificaciones y la pantalla de correos necesitan conexión (no se precachean). Detalle: `docs/modules/f10-notifications.md`.

**Implementado en F8:** `lib/billing/*` (hooks de `/charges`, `/payments`, `/students/:id/billing` y `/class-cancellations`, formularios con montos como texto y centavos enteros), `components/billing/*` (diálogos de pago, cargo y motivo, filas, recibo imprimible con `.print-receipt`), `/admin/pagos`, `/admin/pagos/recibo`, `/admin/clases-canceladas`, cuenta y recuperaciones en la ficha del alumno, "Cancelar clase" en la ficha del grupo y cobro sin conexión (`lib/offline/capture-payment.ts`, `components/offline/offline-payment-dialog.tsx`). Detalle: `docs/modules/f8-billing.md`.

**Implementado en F7:** `lib/offline/*` (Dexie, sesión offline, dispositivo, copia del local, evaluación provisional, cola, sincronización y motor en `offline-context.tsx`), escáner híbrido (`escaner/scanner.tsx`), `/admin/sincronizacion`, `/admin/dispositivos`, service worker `src/sw.ts`. Toda escritura de asistencia que no llega a la API pasa por la cola con su `clientRef`; la API recalcula todo (el resultado del celular se muestra como provisional). Detalle: `docs/modules/f7-offline.md`.

**Implementado en F6:** `/admin/escaner` (pantalla del escáner: cámara en `lib/attendance/use-qr-camera.ts`, decodificador en `qr-decoder.ts`, verificación local en `local-check.ts`, resultado en `scan-outcome.ts`), `/admin/asistencia` y `/admin/asistencia/clase` (página estática, `grupo` y `fecha` validados antes de llamar a la API), diálogos de registro manual y corrección en `components/attendance/*`, QR e historial en la ficha del alumno. Toda escritura de asistencia lleva un `clientRef` UUID v7 (`lib/attendance/client-ref.ts`); F7 los pondrá en la cola offline sin cambiar el contrato. Detalle: `docs/modules/f6-scanner-attendance.md`.

---

## 10. Redis — usos

| Uso | Clave | TTL |
|---|---|---|
| Rate limit (B4, ventana fija `INCR`+`EXPIRE NX`; si Redis cae, contadores en memoria por instancia) | `rl:<nombre>:ip:{ip}` / `rl:<nombre>:u:{userId}` (login, refresh, logout, forgot, reset, password-change, device-register, health-ready); `rl:forgot-email:{sha256}`; B8: `rl:qr-read`, `rl:qr-rotate`, `rl:attendance-scan`, `rl:attendance-manual`, `rl:attendance-correct` (por usuario); B9: `rl:offline-roster` (120/15 min), `rl:offline-sync` (60/15 min) por usuario; B10: `rl:payment-create` (300), `rl:payment-void` (60), `rl:charge-create` (120), `rl:charge-waive` (60), `rl:class-cancel` (60) por usuario y `rl:cron` (30/15 min por IP); B11: `rl:notifications-read` (600), `rl:notifications-read-all` (60), `rl:email-retry` (60) por usuario, `rl:cron-email` (60) y `rl:cron-jobs` (30) por IP; B12: `rl:search` (300), `rl:dashboard` (300), `rl:report-export` (30) por usuario | 1–60 min |
| Anti doble-escaneo | B8: `pg_advisory_xact_lock` por alumno en Postgres (no usa Redis) | transacción |
| Caché de deuda | `debt:{studentId}` | 10 min (se invalida al pagar, anular, condonar o emitir cargos) |
| Búsqueda | B12: **sin caché** (guardaría datos personales y casi no se repite la misma consulta; bastan los índices trigram) | — |
| Estado de la suscripción | B17: `sub:state` (licencia, inicio de la prueba y documentos pendientes; se borra en cada cambio). B20: sus errores de Redis se registran como máximo una vez por minuto por operación | 60 s |
| Dashboard | `dash:{alcance}:{fecha}` (alcance = local, `all` o hash de los locales del SITE_ADMIN; solo números y los 5 mayores deudores) | 2 min |

Redis no es fuente de verdad; si cae, todo sigue funcionando contra Postgres.

---

## 11. Seguridad

- Secretos solo en variables de entorno; validación Zod al arrancar. Clave privada Ed25519 solo en la API.
- `helmet`, CORS cerrado, verificación de `Origin`, cookies seguras, argon2id.
- Autorización por rol **y** alcance de local en cada consulta; tests de autorización por endpoint.
- Rate limiting en login, scan, sync, pagos, reset de contraseña.
- **Datos en el celular**: roster mínimo (sin DNI de apoderados, sin emails), se borra al cerrar sesión; en el celular de la familia solo la imagen del QR de sus hijos y su nombre (F9), también se borra al cerrar sesión; dispositivos revocables; lotes offline firmados por la sesión del usuario y validados por `deviceId`.
- Postgres: RLS activado en todas las tablas como defensa en profundidad (los `REVOKE` a `anon/authenticated` solo aplican si esos roles existen). Bucket de fotos **privado** con URLs firmadas: la API sube con su credencial y nunca expone la ruta del objeto.
- La API no tiene dominio público: solo la recibe `web` (y los cron) por la red privada de Railway. IP del cliente = `X-Real-IP` que el borde de Railway sobrescribe en cada petición (`CLIENT_IP_HEADER=x-real-ip`, B14); `TRUST_PROXY` queda para otros proxies.
- Rol de BD `alq_app` en producción (B14): sin superusuario, sin DDL ni `TRUNCATE`, sin acceso a `_prisma_migrations`; `BYPASSRLS` porque RLS está activo sin políticas. Migraciones y backups con el dueño (`DIRECT_URL`).
- Zona horaria de las sesiones de BD = **UTC** (migración `20261107000000_database_timezone_utc`): `@prisma/adapter-pg` no respeta el offset de `timestamptz`; las fechas de negocio en Lima se calculan en la app.
- Logs (pino) sin datos personales: solo método + ruta (sin query string), redacción de cabeceras de autenticación, contraseñas, tokens, DNI, email, celular, nombres, fecha de nacimiento y dirección. `x-request-id` en cada respuesta.
- Auditoría: altas/bajas/cambios, anulaciones, condonaciones, cancelaciones de clase, overrides, exportaciones, sincronizaciones offline, revocación de dispositivos.
- Cron protegido con `CRON_SECRET` (comparación en tiempo constante); durante una rotación también acepta `CRON_SECRET_PREVIOUS` (B20, `docs/deploy/railway.md` §8). Dependabot + `pnpm audit` en CI.
- **Al final de cada tarea**: auditoría con la skill `security-audit` de Cloudflare.

---

## 12. Despliegue y entornos

| Entorno | Web | API | BD | Redis |
|---|---|---|---|---|
| Local (WSL) | `next dev` :3000 | `nest start --watch` :4000 | Docker `postgres:18` :5433 | Docker `redis:8` :6380 |
| CI | `node .next/standalone/apps/web/server.js` | `node dist/main.js` | `postgres:18-alpine` | `redis:8-alpine` |
| Producción | Railway `web` (`sistema.academia.example.com`) | Railway `api` (solo red privada) | Railway Postgres 18 (volumen) | Railway Redis 8.2 |

- **Configuración completa (servicios, Dockerfiles, horarios, variables sin valores, DNS, backups, rotación): `docs/deploy/railway.md`**. Railway ya no acepta `railway.json` en servicios nuevos: la configuración se aplica con el conector/panel de Railway y se anota en ese documento.
- **Un proyecto Railway** `academia-qr`, región US East, solo `production`, *Wait for CI*. Servicios: `landing` (`academia.example.com` y `www`), `web` (`sistema.academia.example.com`), `api` (pre-deploy `node /opt/db/scripts/deploy-db.mjs`: migraciones → rol `alq_app` → admin inicial), `Postgres`, `Redis`, buckets `student-photos` y `db-backups`, y cuatro servicios cron de la imagen `docker/ops`.
- Red privada: `web` → `http://api.railway.internal:4000`; solo `web` y `landing` tienen dominio (mismo origen, §3).
- `DATABASE_URL` = `alq_app` por la red privada, conexión directa con pool acotado; `DIRECT_URL` = dueño, solo para el pre-deploy y el backup.
- Cron (UTC; Lima = UTC−5; mínimo de Railway: 5 min, la hora puede variar unos minutos): 05:05 `billing`, 08:30 `maintenance`, 13:00 `reminders`, 07:00 `backup`. Correos: la API envía tras cada commit y barre el outbox cada 30 s en el proceso (`MAIL_AUTO_DISPATCH`); `POST /cron/email` queda para uso manual.
- **Backups**: `pg_dump -Fc` diario verificado con `pg_restore --list`, al bucket `db-backups` (la API no tiene sus credenciales), 30 días; restauración descrita en `docs/deploy/railway.md` §7.
- Probar cámara y offline en el celular durante desarrollo: build de producción local (`next build && next start`, el service worker solo se activa en build) + `cloudflared tunnel --url http://localhost:3000`.
- **Costos**: Trial para las pruebas, luego Hobby (USD 5/mes con USD 5 de consumo incluido, luego por uso; estimado USD 6–10/mes con poco tráfico); Pro cuando crezcan los locales. Mailtrap aparte (gratis hasta 4.000 correos/mes y 150/día; Basic desde USD 15/mes sin límite diario). **Asumidos por el cliente**.
- **Portabilidad**: Dockerfiles + cron por HTTP + storage S3 permiten mudarse a otro proveedor sin cambiar código.

---

## 13. Elementos agregados

1. Grupos/categorías con horarios semanales.
2. Foto del alumno para verificar identidad.
3. Registro manual, corrección y justificación de asistencia.
4. Rotación de QR y firma Ed25519.
5. Mensualidad anclada a la fecha de inicio, becas/descuentos (% o soles), otros conceptos (matrícula, uniforme).
6. Pagos parciales/adelantados, anulación con motivo, recibo correlativo por local.
7. Recordatorios automáticos de vencimiento.
8. Consentimiento del apoderado (Ley 29733).
9. Recuperación de contraseña, cambio obligatorio inicial, bloqueo por intentos.
10. Auditoría completa.
11. Reportes y exportación.
12. Zona horaria America/Lima explícita.
13. PWA instalable y **modo offline** con sincronización sin duplicados.
14. Configuración por local (ventana de ingreso, tolerancia, gracia, emails).
15. Estados del alumno e historial de matrículas.
16. Registro y revocación de dispositivos.
17. Búsqueda inteligente con filtros.
18. Cancelación de clases por la academia con crédito de recuperación.
19. Backups diarios de la base de datos.

---

## 14. Skills y configuración para Kilo Code

Kilo Code carga skills (`SKILL.md`) desde `.kilo/skills/` y `.agents/skills/`. Instalar desde la raíz del repo:

```bash
npx skills add https://github.com/cloudflare/security-audit-skill --skill security-audit
npx skills add https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
npx skills add https://github.com/anthropics/skills --skill frontend-design
npx skills add https://github.com/vercel-labs/agent-skills
npx skills add https://github.com/muratcankoylan/Agent-Skills-for-Context-Engineering --skill context-compression
```

> Revisar cada `SKILL.md` antes de instalar. Instalar solo lo necesario (cada skill consume tokens).

**Reducción de tokens:**

- `AGENTS.md` corto; detalle en `docs/modules/<modulo>.md`, leído solo al trabajar ese módulo.
- `.kilocodeignore` (Kilo lo convierte en reglas de permiso de lectura/edición): `node_modules`, `.next`, `dist`, `.turbo`, `coverage`, cliente Prisma generado, lockfiles, `.env*`.
- Un chat por tarea; al cerrar, el agente escribe un resumen de 10–20 líneas en `docs/modules/<modulo>.md`.
- Prompts con alcance cerrado: archivos a tocar, criterios de aceptación y comandos de verificación.

---

## 15. Roadmap de tareas

| # | Tarea | Depende de |
|---|---|---|
| **B1** | Monorepo, Docker (Postgres 17 + Redis 8), Biome, TS base, paquetes base, apps esqueleto, CI, AGENTS.md | — |
| **B2** | `@alq/database`: migración inicial + SQL extra (§6), seed (admin sistema, 2 locales demo, datos de prueba) | B1 |
| **B3** | Núcleo NestJS: env Zod, Prisma/Redis, logger, errores RFC 9457, health, Swagger | B2 |
| **B4** | Auth + RBAC + SiteScope + auditoría + rate limit + dispositivos | B3 |
| **B5** | Locales (con ubicación) y usuarios | B4 |
| **B6** | Alumnos, apoderados, vínculos, fotos, consentimientos | B5 |
| **B7** | Grupos, horarios, planes de cuota, matrículas | B6 |
| **B8** | QR Ed25519 (firma, rotación, SVG) + asistencia online (scan, manual, corrección) | B7 |
| **B9** | Offline sync: roster por deltas, `offline/sync` idempotente, conflictos, revocación | B8 |
| **B10** | Mensualidades ancladas a la matrícula, descuentos (% o S/), cargos manuales, condonación, pagos (incl. offline), asignaciones, recibos, saldo a favor, morosidad, cron de emisión, cancelación de clases y créditos de recuperación | B9 |
| **B11** | Notificaciones + email outbox + Mailtrap + plantillas + cron | B8, B10 |
| **B12** | Búsqueda inteligente, dashboard, reportes, exportaciones | B10 |
| **B13** | Observaciones del cliente (16-nov-2026): pago a cuenta (cronograma de partes por cargo), entrega de uniforme, descanso con corrimiento del ciclo, correos de deuda manuales (también GENERAL_ADMIN), QR de alumno sin matrícula bloqueado, filtro de grupos sin profesor · **Implementado en B13** | B12 |
| **B15** | Carga masiva de alumnos y apoderados desde el Excel del cliente (vista previa con problemas por fila, carga de las familias válidas, grupos y planes que faltan, deuda inicial, uniforme, historial) · solo admin del sistema · **Implementado en B15** | B13 |
| **B14** | Despliegue en Railway (Dockerfiles, servicios, red privada, cron, bucket S3, backups), dominio, DNS de Mailtrap, hardening, auditoría final (antes B13) · **Código en B14** (puesta en marcha B14-D, pruebas en producción B14-E) | todo |
| **B16** | Al eliminar un alumno se borra su foto del bucket; el mantenimiento diario reintenta y limpia los datos anteriores · **Implementado en B16** | B14 |
| **B17** | Planes y suscripción (SaaS, decisiones 33–36): licencia firmada Ed25519 por GafdaTec, estados Prueba/Activa/Gracia/Suspendida, bloqueo del personal por morosidad, límite de alumnos del plan (altas, restauración, reactivación y carga masiva), avisos de vencimiento y de 90 % del límite, datos legales de la academia y aceptación de los documentos legales llenados automáticamente (decisión 37) · **Implementado en B17** | B16 |
| **B18** | Documentos legales versionados (términos del servicio, política de privacidad para familias, acuerdo de encargo de tratamiento — Ley 29733 y DS 016-2024-JUS): historial de versiones con cambios y fecha de vigencia, versiones publicadas congeladas, plazo de 14 días desde que la instalación muestra la versión, rutas públicas de índice y versiones, aviso por correo a los apoderados cuando cambia la política de privacidad y enlace a ella en los correos a familias (la aceptación con registro quién/cuándo/versión ya estaba en B17) · **Implementado en B18** | B17 |
| **B19** | Conservación de datos (Ley 29733): anonimización de alumnos 2 años después de su baja con aviso 30 días antes al admin del sistema, apoderados con su último hijo, pagador de los pagos por 5 años, redacción de la auditoría · **Implementado en B19** | B18 |
| **B20** | Limpieza antes del despliegue: rotación de `CRON_SECRET` sin cortes (`CRON_SECRET_PREVIOUS` + procedimiento), log con límite de los errores de Redis en `sub:state`, e2e `b17-license` idempotente y sin TypeError en los tests de la ficha del alumno · **Implementado en B20** | B19 |
| **B21** | Correo por academia: remitente con el nombre de la academia en el subdominio de envío compartido de GafdaTec, "Responder a" al correo de la academia (`MAIL_REPLY_TO`) y pie de los correos que invita a responder cuando existe; guía de Railway al día (variables, DNS, §8 con cuatro cron) · **Implementado en B21** | B11, B14 |
| **B22** | Plan Multisede renombrado a **Ilimitado** (solo el nombre visible; código `MULTISITE`) · **Implementado en B22** | B17 |
| **B23** | Onboarding (backend): catálogo de guías por rol con versión, avance por usuario (`user_onboarding`), "Primeros pasos" calculado con datos reales, reiniciar / no volver a mostrar · **Implementado en B23** | B4 |
| **F1** | Next.js base: Tailwind 4, shadcn/ui, tema, api-client, TanStack Query, login/recuperar | B4 |
| **F2** | Layout admin: sidebar por rol, selector de local, notificaciones, dashboard + búsqueda inteligente | F1, B12* |
| **F3** | Locales (ubicación/mapa) y usuarios | F2, B5 |
| **F4** | Alumnos y apoderados | F2, B6 |
| **F5** | Grupos, horarios, planes, matrículas | F4, B7 |
| **F6** | Escáner + vistas de asistencia (online) | F5, B8 |
| **F7** | Modo offline: service worker, IndexedDB, cola, sincronización, conflictos, dispositivos | F6, B9 |
| **F8** | Cuotas y pagos (incl. offline), cancelación de clases y recuperaciones | F7, B10 |
| **F9** | Portal apoderado/alumno | F8 |
| **F10** | Notificaciones en la web (B11): campana y página de notificaciones con la API real (borrar los datos de ejemplo de notificaciones), notificaciones en el portal de familias, texto de "Recibir correos" en Mi perfil (solo comunicados generales, decisión 17) y pantalla de soporte de correos para SYSTEM_ADMIN (lista, envíos del día/mes, reintento) | B11, F9 |
| **F11** | Pantallas de reportes (cuatro tarjetas, Excel y CSV) y de auditoría (lista con filtros y "Ver cambios") | B12, F10 |
| **F12** | Accesibilidad (WCAG 2.2 AA: contraste, foco visible, teclado, lectores de pantalla, objetivos táctiles) y modo oscuro | F11 |
| **F13** | e2e con Playwright contra la API real en cada push (ingreso por rol, escaneo de QR, cobro, portal de la familia, descarga de un reporte) y pulido PWA (íconos PNG Android/iOS con el ícono de franjas, pantalla de inicio, aviso de versión nueva, revisión del precache) · **Implementado en F13** | F12 |

| **F14** | Landing pública de la academia (`apps/landing`, export estático + Caddy, SEO local, sin enlaces al sistema) y `noindex` del sistema · **Implementado en F14** | F13 |
| **F15** | Pantallas de las observaciones del cliente (B13), parte 1: pago a cuenta al cobrar, en cada cargo, en el cargo manual, en el recibo y en el portal; uniforme entregado (tarjeta, filtro `uniform=pending`, portal); descanso en la matrícula (vista previa, historial, terminar antes, anular, etiquetas) · **Implementado en F15** | B13 |
| **F16** | Pantallas de las observaciones del cliente (B13), parte 2: botones de correo de deuda (alumno y "Enviar a todos los morosos" con vista previa), alerta roja "ALUMNO NO MATRICULADO" a pantalla completa (variantes pausa/descanso, vibración/sonido) y profesor visible en el horario del portal, la próxima clase y junto al QR, con "Sin profesor" y filtro en grupos · **Implementado en F16** | F15 |
| **F18** | Pantallas anchas, parte 1 (laptops y monitores, el scroll sigue cuando hace falta): contenido hasta 1760 px, barra lateral plegable, ficha del alumno en 2/3 columnas, inicio lado a lado, filtros en una fila y paginación con 25/50/100 por página en Alumnos, Apoderados, Cuotas, Pagos y Asistencias · **Implementado en F18** | F16 |
| **F17** | Pantalla de carga masiva (B15): descargar plantilla, subir, vista previa con conteos y problemas (descargables), confirmar, resultado e historial; filtro de apoderados con autorización pendiente · **Implementado en F17** | B15 |
| **F20** | Pulido de los diálogos: títulos de sección únicos, "Opcional" como etiqueta, unidades dentro del campo, filas alineadas, "Nuevo alumno" y "Local" equilibrados · **Implementado en F20** | F19 |
| **F21** | Escáner con respuesta a la vista (color, sonido y vibración sobre la cámara, "Entendido" para cuota vencida y rechazos, contador, mismo QR en 30 s sin reenviar) y lectores QR USB/Bluetooth en modo teclado · **Implementado en F21** | F20 |
| **F19** | Pantallas anchas, parte 2: fichas de apoderado y grupo, demás listas, diálogos en dos columnas, reportes y portal de familias y alumnos en PC; página y filtros de las listas en la URL (el texto buscado nunca) · **Implementado en F19** | F18 |
| **F22** | Pantallas de suscripción (B17): "Mi plan" (plan, uso de alumnos, vencimiento, activar licencia con los documentos, datos de facturación y contrato, botón "Mejorar plan"), avisos de prueba, gracia, documentos y 90 % / 100 % del límite, pantalla de servicio suspendido para el personal (el portal de familias sigue igual) · **Implementado en F22** | B17 |
| **F23** | Pantallas legales (B18): páginas públicas `/legal/terminos` y `/legal/privacidad` (versión vigente, versiones anteriores y próxima), aceptación obligatoria del admin del sistema en su primer ingreso y al cambiar de versión (con "qué cambió"), enlaces en login y portal (los correos ya enlazan la política desde B18) · **Implementado en F23** | B18, F22 |
| **F24** | Pendientes de producto: lector USB que no se corta al abrir el escáner (pausas de la página dentro del código) y pantalla "Datos por anonimizar" con los alumnos que anonimizará B19 · **Implementado en F24** | F21, B19 |
| **F25** | Onboarding (pantallas): bienvenida, guías interactivas por pantalla y rol (Driver.js + GSAP), sugerencias, menú de ayuda y "Primeros pasos" en el panel y el portal · **Implementado en F25** | B23 |
| **F26** | Guías de las fichas del alumno, del apoderado y del grupo (una vez por tipo de ficha) · **Implementado en F26** | F25 |

\* F2 puede maquetar la búsqueda con datos simulados y conectarla al terminar B12.

Cada tarea cierra con: lint + typecheck + tests en verde → auditoría de seguridad → actualización de `docs/modules/*` y de este documento si cambia la arquitectura.

---

## 16. Decisiones

**Resueltas (05-nov-2026):**

1. La deuda **no bloquea** la asistencia: alerta en el escáner y aviso a los apoderados (email + in-app).
2. ~~Un email por cada asistencia.~~ Reemplazada por la decisión 17 (un email por alumno y día al apoderado principal).
3. Locales con nombre y ubicación completa.
4. ~~Costos de infraestructura asumidos por el cliente.~~ Reemplazada por la decisión 33 (SaaS: GafdaTec asume servidores, dominio y correo).
5. Búsqueda inteligente de alumnos y apoderados en el dashboard.
6. Funcionamiento sin Internet con sincronización posterior.
7. Cuenta de portal del alumno **opcional** (07-nov-2026, B6): el staff la crea cuando el alumno tiene edad para usarla; si no, el apoderado ve el QR de su hijo.
8. Matrículas (07-nov-2026, B7): una matrícula PAUSADA conserva el cupo; cambiar de grupo = cerrar la matrícula y crear otra; los planes no se borran, se archivan.
9. Asistencia (07-nov-2026, B8): matrícula PAUSADA = sin clase; el escaneo QR no genera auditoría (sí los registros manuales y correcciones); un registro de asistencia nunca se borra ni cambia de alumno/grupo/fecha: se corrige su estado con motivo.
10. **Hosting en Railway** (09-nov-2026): web, API, Postgres, Redis, cron y bucket en un solo proveedor, más barato que Vercel + Supabase + Upstash; la API pasa a contenedor persistente; Dockerfiles y cron por HTTP para no atarse a la plataforma.
11. **Regla de cobro** (09-nov-2026, respuestas del cliente): mensualidad anclada al día de inicio (15/11 → 15/12); monto fijo con descuentos por alumno en % o en soles; las clases no usadas no se acumulan ni se recuperan si falta el alumno; si la academia cancela, el alumno recibe una **clase de recuperación** (la fecha de pago no cambia); pagar tarde no mueve el ciclo.
12. **Otros cobros** (09-nov-2026): matrícula, uniforme y otros conceptos como cargos manuales.
13. **Modo offline en la web** (09-nov-2026, F7): escáner híbrido (online como F6; la cola solo cuando no hay conexión o la petición falla, con el mismo `clientRef`), sesión offline de 72 h solo para escáner y bandeja, cerrar sesión conserva la cola del mismo usuario y borra la copia del local, bandeja de sincronización, pantalla de dispositivos y registro manual sin conexión.

14. **Pagos en la web** (10-nov-2026, F8): reparto automático a las cuotas más antiguas con opciones de elegir cuotas o pagar por adelantado; recibo imprimible desde el navegador (el envío por correo es B11); **cobro sin conexión simple** (monto, método y n.º de operación; el servidor reparte el dinero y asigna el recibo definitivo al sincronizar; el celular muestra un recibo provisional).
15. **Cancelación de clases** (10-nov-2026, F8): se registra desde la ficha del grupo y se consulta/revierte en "Clases canceladas"; la vigencia del crédito es `makeupCreditDays` del local (30 por defecto) y se usa en cualquier grupo activo del mismo local (regla B10).

16. **Portal de familias** (10-nov-2026, F9): el **QR se guarda en el celular** de la familia para mostrarlo sin Internet (es la misma credencial que ya tienen, equivalente a una captura; rotarlo sigue invalidando las copias y la copia se renueva al conectarse; sesión offline de 30 días solo para esa pantalla; se borra al cerrar sesión) · el apoderado edita en "Mi perfil" su celular, dirección, recibir correos y la **autorización de imagen** (retirarla exige confirmar el borrado de las fotos) · sin notificaciones en el portal hasta B11 · sin abrir/imprimir recibos desde el portal por ahora (`/payments/:id` sigue siendo solo del personal).

17. **Correo** (11-nov-2026, B11): proveedor **Mailtrap** (plan gratis con más envíos que Resend: 4.000/mes y 150/día frente a 3.000 y 100/día) · para ahorrar envíos solo se manda **un correo por alumno y día** (asistencia + aviso de deuda) **al apoderado principal**, y el de restablecer contraseña; recibos, recordatorios y clases canceladas solo in-app por ahora · **sin tope de envíos** en el sistema: si se supera el plan, el cliente paga el plan mayor · recordatorios de cuota in-app a las 08:00 · "Recibir correos" del apoderado queda para comunicados generales futuros (la web ajusta ese texto en una F posterior).

18. **Notificaciones en la web** (11-nov-2026, F10): la campana consulta solo el contador cada minuto y pide la lista al abrirse; los avisos con destino abren la pantalla correspondiente (cuotas, sincronización, ficha del alumno o página del hijo en el portal); las familias ven sus avisos en `/portal/notificaciones`; "Recibir correos" del apoderado se presenta como comunicados generales; el administrador del sistema revisa y reintenta correos en "Correos" (sin reintentar restablecer contraseña).

19. **Reportes** (11-nov-2026, B12): padrón de alumnos (reemplaza el Excel actual), asistencia (detalle y resumen con %), pagos recibidos (caja) y morosidad, en **CSV y Excel**; el staff ve datos completos (DNI del alumno, nombre y celular del apoderado principal) y nunca correo ni dirección; el administrador general también exporta; cada exportación se audita; B12 conecta la búsqueda y el dashboard de la web y las pantallas de reportes quedan para F11.

20. **Pantallas de reportes y auditoría** (11-nov-2026, F11): F11 se divide en F11 (pantallas de reportes y auditoría) y F12 (accesibilidad, e2e con Playwright y pulido PWA); reportes en cuatro tarjetas con filtros y dos botones (Excel y CSV); auditoría en tabla con un panel "Ver cambios" que muestra los campos antes/después en formato legible (DNI enmascarado como lo guarda la API).

21. **Accesibilidad y modo oscuro** (11-nov-2026, F12): F12 se divide en F12 (accesibilidad WCAG AA + modo oscuro, que tocan los mismos colores) y F13 (e2e con Playwright en cada push, solo Chromium escritorio + celular emulado, y pulido PWA con el ícono de franjas actual); el tema sigue al dispositivo por defecto y se elige Claro/Oscuro en el menú de la cuenta (guardado en el navegador); el QR y el recibo impreso siempre en blanco.

22. **e2e y app instalable** (12-nov-2026, F13): las pruebas e2e corren en un job propio de GitHub Actions en paralelo al CI (mismo push, casi el mismo tiempo) y suben el reporte de Playwright si fallan; la app instalada abre según el rol (escáner para quien toma asistencia, panel para los demás administradores, QR de sus hijos para las familias), también sin Internet con la sesión guardada; una versión nueva se avisa con un botón "Actualizar" y nunca recarga sola (no corta un escaneo); pantallas de arranque para Android (automática) y para los iPhone comunes, generadas desde el mismo ícono de franjas.

23. **Landing pública** (12-nov-2026, F14): app aparte `apps/landing` en el dominio raíz, solo informativa, **sin ningún enlace ni texto que lleve al sistema** (que pasa a `sistema.<dominio>`, con `noindex`); sin formulario de contacto (WhatsApp/teléfono/correo cuando el cliente los entregue); sin precios publicados; testimonios solo reales con permiso; noticias y una página por sede para el SEO local; estilo "franja y cancha" con movimiento moderado; el **escudo oficial** queda apagado (`BRAND.crest = null`) hasta que el cliente confirme el permiso; direcciones, teléfonos, horarios, fotos y cifras quedan pendientes del cliente.

24. **Observaciones del cliente** (16-nov-2026, B13/F15; el despliegue pasa a B14): **pago a cuenta** = cronograma de 2 a 6 partes con monto y fecha por cargo (mensualidad, matrícula, uniforme…); solo es deuda la parte cuya fecha pasó · **uniforme**: registro de la entrega (fecha, qué se entregó, quién recibió, quién entregó), independiente del pago, anulable con motivo · **descanso** con fechas (desde–hasta, motivo, hasta 90 días): esos días no hay clase (el QR lo avisa) y el ciclo mensual se corre esos mismos días; terminar antes o anular devuelve los días · **correos de deuda** solo a mano (alumno o "todos los morosos" del local), uno por alumno al día, al apoderado principal; los envían el admin del sistema, el del local **y el general** (única escritura del admin general) · **QR sin matrícula** vigente (finalizada, en pausa, en descanso o que aún no empieza) nunca registra asistencia: alerta roja sin registro manual; con Internet y sin Internet · **profesor** por grupo, más visible en el portal.

25. **Pantallas de las observaciones del cliente, parte 1** (17-nov-2026, F15): F15 se divide en F15 (pago a cuenta, uniforme, descanso) y F16 (correos de deuda, alerta del escáner, profesor); el filtro "Uniforme pendiente" se resuelve en la API (`GET /students?uniform=pending`, único cambio de API de F15); la vista previa del descanso se calcula en la web (exacta para planes anclados a la matrícula) y al guardar se muestra la fecha real de la API; tras un pago parcial se pregunta "¿cuándo paga el resto?" (se puede responder "Ahora no" y definirlo después desde el cargo).
26. **Pantallas de las observaciones del cliente, parte 2** (17-nov-2026, F16): correos de deuda con botón por alumno en la ficha y "Enviar avisos a todos los morosos" en Pagos → Vencidas (vista previa + confirmación; nunca se envían solos); la alerta del escáner por matrícula es una capa roja a pantalla completa que detiene la cámara hasta "Siguiente alumno", con vibración larga y tono de error (interruptor "Sonido" recordado en el celular); el profesor se muestra en el horario, la próxima clase y junto al QR del portal, con etiqueta y filtro "Sin profesor" en Grupos y un aviso en el inicio del admin. La próxima clase se calcula en la web con el horario (no conoce las clases canceladas).
27. **Pantallas anchas** (17-nov-2026, F18/F19): el cliente usa laptops; en PC el diseño debe acomodarse al ancho (no "cero scroll": el scroll sigue cuando hace falta). Referencias 1366×768, Full HD al 125 % (1536×730) y 1920×1080; por debajo de 1280 px se conserva el diseño de una columna (también con zoom al 200 %, WCAG 1.4.10). Listas largas con paginación (25/50/100, la elección se recuerda en el navegador). La ficha cambia de distribución con JavaScript (`useScreenWidth`) para que el orden del teclado y del lector de pantalla coincida con lo que se ve. F18 = base + ficha del alumno + inicio + listas principales; F19 = el resto y el portal de familias y alumnos. F19 (decisión del usuario): página y filtros de **todas** las listas en la URL para volver al mismo lugar con "Atrás"; el texto del buscador queda fuera de la URL (datos de menores) y se guarda solo en la pestaña; ficha del hijo en PC con QR y horario a la izquierda, asistencias y pagos a la derecha.
28. **Carga masiva desde Excel** (17-nov-2026, B15/F17, antes del despliegue): solo el admin del sistema; se envía al cliente una plantilla con listas desplegables y una columna de revisión; al cargar, las filas con error se **omiten por familia** y se listan (no todo o nada); los locales se crean a mano antes; grupos (con horarios) y planes se crean si faltan; los apoderados sin autorización de datos (Ley 29733) **se cargan como pendientes** y no reciben cuenta de acceso hasta registrarla; la deuda al día de la carga es **un solo cargo** con el monto total y la "fecha del próximo pago" debe ser hoy o futura; la carga no crea cuentas ni envía correos. F17 (decisiones del usuario): las observaciones se descargan en **CSV** generado en el navegador; los apoderados pendientes tienen filtro en Apoderados y **aviso en el inicio** del admin.
29. **Despliegue** (17-nov-2026, B14): dominio `academia.example.com` en Namecheap (landing en la raíz y `www`, sistema en `sistema.`); correos reales con Mailtrap desde `support@academia.example.com` (sin buzón ni `MAIL_REPLY_TO` por ahora; **desde B21 ver la decisión 45**); Railway Trial para probar y luego Hobby; solo producción; producción arranca vacía con el admin `admin@academia.example.com` y los datos se cargan con la carga masiva (B15/F17); la landing se publica **sin indexar** hasta tener datos y fotos reales; PostgreSQL 18 también en local y CI; se incluyen los pendientes pequeños (DNI en auditoría, límite en `/users`, aviso de `pg`).
30. **Eliminar alumno borra su foto** (19-nov-2026, B16, tras la prueba en producción B14-E): la foto del menor no se conserva cuando deja de ser alumno; orden "objeto primero, referencia después" (un fallo del bucket nunca deja objetos imposibles de encontrar) y el barrido diario de mantenimiento reintenta; restaurar al alumno no recupera la foto (privacidad antes que comodidad).
31. **Diálogos pulidos** (19-nov-2026, F20, pedido del usuario con capturas de "Nuevo alumno" y "Nuevo local"): todos los diálogos usan los mismos bloques (`FormSection`, `FormField optional`, `Input suffix`); las etiquetas son de una línea y las unidades van dentro del campo; en dos columnas, las columnas deben quedar de alto parecido (la segunda puede ir en panel). Los textos de negocio y los flujos no cambian.
32. **Escáner con respuesta a la vista y lectores USB** (19-nov-2026, F21, prueba del usuario en su celular: tomó 6 veces la misma asistencia sin notarlo): cada lectura responde sobre la cámara con color, sonido y vibración; la cuota vencida y los rechazos esperan "Entendido"; el mismo QR dentro de 30 s se responde en el celular sin enviarse; los lectores USB/Bluetooth en modo teclado usan el mismo camino que la cámara (deben tener el mismo idioma de teclado que el equipo).
33. **Modelo SaaS por instalación** (22-nov-2026, usuario): el producto se vende como suscripción; GafdaTec asume servidores (Railway, una instalación por academia en su cuenta; plan Pro con las primeras ventas, Alianza Lima sigue en Hobby), dominio (un dominio propio con un subdominio por academia) y correo. Multiacademia (una sola instalación para todas) queda para más adelante, por partes.
34. **Planes** (22-nov-2026, usuario): Básico hasta 80 alumnos S/79 al mes, Estándar hasta 250 S/129, Multisede sin límite S/199 (**desde B22 se llama Ilimitado**, decisión 46); pago anual = 10 meses; **prueba de 7 días** para demos. Los límites viajan en la licencia (se cambian sin código); los precios solo se muestran en "Mi plan".
35. **Morosidad y límite** (22-nov-2026, usuario): vencida la fecha pagada hay **7 días de gracia** con aviso; luego **suspensión**: el personal solo ve "Mi plan" (datos intactos, nada se borra) y el **portal de familias sigue funcionando** (QR y horario). Cuentan para el límite los alumnos no eliminados y no retirados (ACTIVE y SUSPENDED); desde el **90 %** se avisa con la opción de **mejorar a Estándar o Multisede**; al 100 % no se puede crear, restaurar, reactivar ni importar alumnos.
36. **Licencia firmada** (22-nov-2026): GafdaTec firma la licencia con una clave Ed25519 que nunca sale de su equipo; cada instalación tiene la clave pública y su `INSTANCE_ID`. La licencia se activa pegándola en "Mi plan" (admin del sistema) o con `LICENSE_TOKEN` en Railway; renovar = emitir una licencia nueva. Sirve igual para la licencia premium en servidores de terceros. Correo: una sola cuenta Mailtrap de GafdaTec (plan Basic, sin tope diario) y un subdominio de envío para todas las academias, con el nombre de la academia como remitente y su correo en "Responder a".
37. **Documentos legales automáticos** (22-nov-2026, usuario): nadie redacta documentos por academia. El abogado revisa una plantilla por documento (términos, encargo de tratamiento, privacidad para familias); al activar la licencia el admin del sistema completa los datos de la academia (razón social, RUC validado, domicilio fiscal, representante, contacto), ve los documentos ya llenos y los acepta. Se guarda una copia exacta (texto, hash SHA-256, datos, usuario, fecha) que no se puede modificar y se envía la constancia por correo a la academia y a Gafda. La licencia lleva el RUC de quien paga y debe coincidir con el de la academia. Pasa de B18 a B17; B18 queda para cambios de versión y páginas públicas que falten.
38. **Clientes sin RUC** (22-nov-2026, usuario): la academia puede contratar como persona natural solo con DNI (o carné de extranjería), como persona natural con RUC 10 o como empresa con RUC 20. Se valida el formato (DNI con su dígito verificador, RUC con módulo 11), no la identidad: Gafda la confirma con el pago. Los documentos cambian solos la cláusula de las partes según el tipo; a la persona sin RUC se le emite boleta.
39. **Pantallas del plan** (22-nov-2026, F22): "Mi plan" está en el menú de todo el personal porque todos sufren la suspensión, pero solo el admin del sistema actúa (licencia, datos, documentos); el admin general lo ve en solo lectura y el de local solo ve el estado. Los avisos que piden actuar (prueba, renovación, documentos, 90 %) van solo al admin del sistema, para no llenar de mensajes la pantalla del personal; la gracia y el plan lleno sí llegan a todos los que los sufren. Suspendido, el personal ve una sola pantalla que explica que los datos están intactos y que las familias siguen entrando. "Mejorar a …" (uno por plan superior, por WhatsApp y por correo) abre el mensaje con el plan elegido, su precio con IGV y el código de la instalación (no hay pago en línea). Los precios se muestran con IGV por transparencia (revisión del usuario). Bajar de plan se hace al renovar: Gafda emite la siguiente licencia con el plan menor; no se borra nada y, si hay más alumnos que el nuevo límite, solo se bloquean las altas.
40. **Versiones de los documentos legales** (22-nov-2026, B18; aviso a familias decidido por el usuario): cada documento tiene un historial; un cambio de texto siempre es una versión nueva revisada por el abogado (las publicadas no se editan). El admin del sistema tiene 14 días para aceptar términos y encargo de tratamiento desde que su instalación muestra la versión (o desde su fecha de vigencia si es posterior). Cuando cambia la política de privacidad se avisa por correo una vez a cada apoderado; la primera versión que ve una instalación no se avisa. La purga automática de alumnos retirados a los 2 años queda como tarea aparte (B19, decisión 42).
41. **Pantallas legales** (22-nov-2026, F23): los términos y la política de privacidad tienen páginas públicas con todas sus versiones. El admin del sistema ve un diálogo al ingresar mientras haya documentos pendientes; puede posponerlo ("Revisar después") hasta su siguiente ingreso, porque el plazo de 14 días ya lo hace cumplir la API (suspende al personal al vencer). El diálogo no guarda nada en el navegador.
42. **Conservación y anonimización** (23-nov-2026, B19; decisiones del usuario): anonimizar, nunca borrar; el plazo de 2 años cuenta desde la primera baja (retiro, o eliminación sin retiro) y se anula si el alumno vuelve; aviso al admin del sistema 30 días antes (nadie se anonimiza sin ese aviso); los apoderados se anonimizan con su último hijo; los pagos guardan al pagador (nombre del alumno, nombre y DNI del apoderado principal) 5 años desde el pago; la auditoría se redacta (es la única modificación que permite). Las deudas abiertas no detienen la anonimización. Proceso diario `POST /cron/purge`.

43. **Limpieza antes del despliegue** (23-nov-2026, B20; decisiones del usuario): la rotación de `CRON_SECRET` se hace con doble secreto (`CRON_SECRET_PREVIOUS` aceptado mientras dura, con un warn por cada uso) más un procedimiento escrito, en lugar de un secreto por cron; los errores de Redis en `sub:state` se registran con un warn como máximo por minuto por operación, sin datos y sin cambiar `/health`.

44. **Lector USB al abrir el escáner y lista de datos por anonimizar** (23-nov-2026, F24; decisión del usuario: ambos pendientes en una sola tarea): una pausa de la página de hasta 1 s (máx. 3) dentro de un texto que empieza como código `ALQR1` no corta la lectura del lector; la lista de quiénes se anonimizarán la ven el admin del sistema y el admin general (como la auditoría), sin acciones: para detener la anonimización se reactiva o restaura al alumno desde su ficha.

45. **Correo por academia** (23-nov-2026, B21; decisión del usuario): una sola cuenta de Mailtrap de GafdaTec y un subdominio de envío para todas las instalaciones; remitente con el nombre de la academia (`MAIL_FROM`, parte local = `INSTANCE_ID`) y "Responder a" su correo real (`MAIL_REPLY_TO`). No se usa el dominio propio de cada academia (habría que verificar sus DNS y todas comparten la reputación de la cuenta). Reemplaza la parte de correo de la decisión 29.

46. **Plan Ilimitado** (23-nov-2026, B22; decisión del usuario): el plan sin límite de alumnos se llama "Ilimitado" en lugar de "Multisede" (vale también para una sola sede). Solo cambia el nombre visible; el código `MULTISITE` se mantiene para no invalidar licencias ni migrar la base. Precios y límites sin cambios.

47. **Onboarding dentro de la aplicación** (24-nov-2026, B23; pedido del usuario): guías por pantalla y rol en el orden de uso del sistema, bienvenida en el primer ingreso y lista "Primeros pasos". El avance se guarda en la base por usuario (no en el navegador: sigue al usuario entre equipos); una versión nueva de una guía la vuelve a ofrecer. Rutas `@SelfService`; los datos de la lista se consultan en el alcance del usuario y solo devuelven sí/no.

48. **Guías con Driver.js + GSAP** (24-nov-2026, F25; decisión del usuario): Driver.js (MIT, liviano, sin dependencias) para resaltar y posicionar; GSAP solo para animar (tarjeta de cada paso, bienvenida, sugerencia y "Primeros pasos"). Descartadas: Shepherd.js (AGPL/comercial), Intro.js (licencia comercial), Onborda (duplica animaciones con Framer Motion) y React Joyride (sin versiones desde 2024). Las guías se ofrecen, nunca se imponen: solo la bienvenida es un diálogo; el resto es una sugerencia que se cierra para siempre o el botón de ayuda.

49. **Guías de las fichas** (24-nov-2026, F26; pedido del usuario): la ficha de un alumno, apoderado o grupo tiene una guía propia que se ofrece solo la primera vez que se abre una ficha de ese tipo. El avance es por tipo de ficha (la ruta es la misma para todos los registros; el `id` va en la consulta), no por registro: abrir otras fichas no vuelve a ofrecerla.

**Abiertas:**

1. Altas y ediciones de datos maestros siguen necesitando conexión (solo asistencia y cobros funcionan sin Internet).

---

## 17. Flujo de trabajo por tarea (B/F)

1. **Implementación**: desde B6 Claude escribe el código y lo verifica en su entorno; entrega `apply-bN.sh` (sin commit) y `scripts/verify-bN.sh`.
2. **Verificación objetiva por el humano**: el reporte de quien implementa NO cuenta como prueba. El humano ejecuta `bash scripts/verify-bN.sh 2>&1 | tee verify-bN.log` en su terminal y pega el SUMMARY en el chat de Claude, que lo revisa contra esta arquitectura.
3. **Correcciones** si hay desviaciones (Bx.1, Bx.2…), también sin commit.
4. **Auditoría de seguridad** con la skill `security-audit` (sin modificar código).
5. Corrección de hallazgos críticos/altos y re-auditoría.
6. **Cierre**: solo si todo pasa → un commit por tarea (`feat(bN): …` / `chore(bN): …`) y push a `https://github.com/gafdatec/academia-qr.git` (rama `main`; nunca `--force`).
