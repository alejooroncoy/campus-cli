# campus-cli — Agent Guide

## Publicación del sitio en producción

- Publicar mediante PR a `main` y el workflow `Publish site from checked main`.
- No ejecutar `vercel --prod`, `vercel deploy --prebuilt --prod`, `vercel promote`,
  `vercel rollback` ni `vercel alias set` para publicar cambios locales. Una subida
  reemplaza todo el sitio y puede restaurar pantallas antiguas de otro checkout.
- Vercel compila `main` sin asignar automáticamente el dominio. Solo el workflow
  protegido `Production` puede asignar `campuscli.com` después de CI y de verificar
  que el commit sigue siendo el último de `main` y no retrocede producción.
- Para reintentar una publicación usar `gh workflow run site-production.yml --ref main`.
  No acepta commits antiguos ni el contenido de un directorio local.
- Mantener `autoAssignCustomDomains=false`. Una recuperación intencional se hace
  con un commit de reversión en `main`, con los checks normales.
- Verificar `https://campuscli.com/build-info.json` contra el SHA publicado.

El procedimiento detallado está en `docs/site-production.md`, documento local que no se versiona.

This CLI/MCP server gives agents direct access to a student's university campus systems. Blackboard Learn uses `blackboard_*`. Compatible Moodle sites use read-only `moodle_*` tools.

## Campus local gratuito y Campus Plus hospedado (3.3+)

`campus login` (alias `campus account login`) mantiene la cuenta Campus obligatoria y el flujo de consentimiento actual. El relay verifica las cookies universitarias, las guarda cifradas en el vault y el cliente conserva una copia local ligada a esa cuenta y endpoint. Las contraseñas y cookies de Microsoft/Google permanecen en el equipo.

Los comandos `campus …` y `campus mcp` ejecutan las consultas en la PC gratuitamente, con identidad Campus autenticada y conexión verificada en el vault. La verificación de cuenta y la sincronización no consumen consultas hospedadas. La renovación desde CLI usa el navegador de la PC y actualiza el vault y la copia local.

`campus hosted …`, `campus hosted mcp` y el endpoint remoto usan la misma autorización y sesión del vault; activar Plus no exige reconectar la universidad. Las consultas hospedadas tienen 10 consultas gratuitas de prueba y luego requieren Plus. No se cambia automáticamente de modo ante errores. Las confirmaciones de entregas y escrituras sensibles siguen siendo obligatorias en local; el relay ofrece lecturas de Blackboard y Moodle.

## Setup

Before using any tool, the user must be authenticated:

```bash
campus login              # opens browser for Microsoft SSO
campus whoami              # verify session is active
```

If you get `Not authenticated`, ask the user to run `campus login`.

The read-only `campus_apa7_guidance` tool is the exception to the Blackboard-session requirement: hosts may expose it to an authenticated, entitled Campus account without a current Blackboard session. Its host-provided authorization check must still fail closed.

## Moodle por catálogo

En el MCP remoto usa `campus_add_university` con el enlace público de Moodle y el país indicado por el estudiante. Para reconectar usa `campus_connect_moodle` o entrega el enlace privado de Campus devuelto por la consulta. Nunca pidas contraseñas, cookies ni códigos en el chat.

En el equipo local usa `campus login --university-url <URL de login> --country <país ISO de dos letras>` o el código devuelto por el catálogo con `campus login --university <código>`. Verifica con `moodle_whoami`. Con `moodle_list_courses`, sigue `nextOffset` hasta `null`. Usa el ID numérico como cadena en `moodle_list_contents`, `moodle_list_assignments` y `moodle_get_grades`. La tabla de tareas solo cubre módulos `assign`. Relaciona `assignmentId` con el ID de tarea al informar la fecha junto con la nota y su rango. Las fechas son UTC. Un guion no demuestra un cero y un enlace no demuestra que se leyó el archivo. La conexión es de solo lectura y requiere volver a iniciar sesión al vencer.

## Primary workflow (Blackboard)

```
1. blackboard_list_courses                           → find the relevant courseId
2. blackboard_list_assignments <courseId>            → see pending tasks + due dates
3. blackboard_get_grades <courseId>                  → check current grades
4. blackboard_list_contents <courseId>               → browse course materials
5. blackboard_list_contents <courseId> <parentId>    → navigate into a subfolder
6. blackboard_list_attachments <courseId> <contentId>→ find downloadable files
7. blackboard_list_discussions <courseId>              → list Ultra course discussions
8. blackboard_get_discussion / blackboard_list_discussion_messages / blackboard_list_discussion_replies
                                                       → read discussion prompts, posts, and replies
```

### Feedback workflow

```
1. blackboard_get_assignment_feedback <courseId>    → scores + instructor comments + rubric criterion comments + feedback files for all assignments
2. blackboard_download_feedback_file <ids>          → download an annotated file the professor attached to the grade
```

La retroalimentación incluye `attempt.rubricFeedback`: revisa `status` y muestra los `criterionComments` junto al criterio y su puntaje. `restricted`/`unavailable` indica que no se pudo leer la rúbrica; no significa que el profesor no comentó.

## Agent behavior rules

- **Always confirm before submitting** (`blackboard_submit_attempt`). Show the user what will be submitted and ask for confirmation. The server also requires direct MCP elicitation and fails closed when the client cannot show it. `blackboard_save_attempt_draft` (saving progress without sending) does not need this confirmation — only the final submit does.
- **Downloads are sandboxed** — MCP downloads go under `~/Downloads/campus-cli` (or the user-configured `CAMPUS_DOWNLOAD_DIR`). `outputDir` is a relative subdirectory, never an arbitrary path, and existing files are not overwritten.
- **`blackboard_save_attempt_draft`/`blackboard_submit_attempt` only work on file/text/link-submission columns** — not on quiz-style columns with interactive questions (both look identical from `blackboard_list_assignments`, since Ultra treats tests and assignments as the same `resource/x-bb-asmt-test-link` content type). If Blackboard returns `400` with a message like "Attempts cannot be created for assessments with non-presentation-only questions", that column is actually a quiz/test — tell the user, don't retry. A `403 bb-rest-attempt-past-due-exception` is expected/normal once the due date has passed and late attempts aren't allowed — same as the web UI would show, not a bug.
- **Show grades in context** — when showing grades, also show the assignment name, max score, and due date if available.
- **Navigate content recursively** — if the user asks for materials, explore subfolders using `blackboard_list_contents` with `parentId`.
- **Verify academic schedules with the right source** — for questions about deliverables, advances, due weeks, grading weights, or what to prepare for class, first explore the course content recursively and inspect the official course presentation/guide (often “About the Course” or Week 1), then the syllabus, then assignment briefs and templates. Treat these as distinct evidence: the presentation/guide defines the assessment structure and weights; the syllabus confirms official weeks and evaluations; a brief/template only identifies possible work materials; `blackboard_list_assignments` alone confirms that a submission is currently published and its due date.
- **Report evidence, not guesses** — separate the answer into: confirmed schedule, currently published Blackboard task, and details not yet specified. Name the file/section supporting each claim. If the student mentions “advances” but the syllabus shows only one global evaluation, investigate that discrepancy before answering. Never infer that a template is a specific advance without an explicit assignment in an official source; say the exact scope is not yet published instead.
- **Use `blackboard_raw_api` for anything not covered** — it is restricted to `/learn/api/public/`. `POST`, `PUT`, `PATCH`, and `DELETE` require direct user confirmation through MCP elicitation.
- **Session errors are recoverable** — if you get a session error, tell the user to run `campus login` (not a fatal error).
- **Respect rate limits** — don't fan out more than 5 parallel API calls.

## Key IDs

Course IDs look like `_529580_1`. Content and column IDs follow the same pattern.

## Useful endpoints (via blackboard_raw_api)

```
GET /learn/api/public/v1/users/me
GET /learn/api/public/v1/users/{userId}/courses
GET /learn/api/public/v1/courses/{courseId}/contents
GET /learn/api/public/v1/courses/{courseId}/contents/{id}/children
GET /learn/api/public/v1/courses/{courseId}/announcements
GET /learn/api/public/v2/courses/{courseId}/gradebook/columns
GET /learn/api/public/v2/courses/{courseId}/gradebook/columns/{id}/attempts
GET /learn/api/public/v1/courses/{courseId}/contents/{id}/attachments
GET /learn/api/public/v1/courses/{courseId}/contents/{id}/attachments/{id}/download
```

## MCP tools available

| Tool | What it does |
|------|-------------|
| `blackboard_whoami` | Current student info |
| `blackboard_system_version` | Server version |
| `blackboard_list_courses` | All enrolled courses |
| `blackboard_get_course` | Single course details |
| `blackboard_list_contents` | Course materials tree |
| `blackboard_list_announcements` | Course announcements |
| `blackboard_recent_changes` | What the professor added/edited lately, newest first, with folder path, files and Peru time (one call; folder dates in `list_contents` are not reliable for this) |
| `blackboard_list_discussions` | Ultra course discussions |
| `blackboard_get_discussion` | One Ultra discussion prompt/topic |
| `blackboard_list_discussion_messages` | Top-level posts in an Ultra discussion |
| `blackboard_list_discussion_replies` | Replies to a discussion post |
| `blackboard_get_discussion_thread` | Ultra discussion with posts, replies, and embedded media metadata |
| `blackboard_list_assignments` | Tasks with due dates + grades |
| `blackboard_list_attempts` | Submission history |
| `blackboard_get_grades` | Full grade report for a course |
| `blackboard_list_attachments` | Files in a content item |
| `blackboard_download_attachment` | Download file to disk |
| `blackboard_download_file_url` | Download a bbcswebdav URL directly |
| `blackboard_upload_attempt_file` | Upload a local file (image, PDF, etc.) and get a fileUploadId |
| `blackboard_save_attempt_draft` | Save text/files to an attempt WITHOUT submitting (stays open for editing) |
| `blackboard_submit_attempt` | Submit assignment (confirm first!) |
| `blackboard_get_assignment_feedback` | Scores + instructor comments + feedback files for all assignments in a course |
| `blackboard_download_feedback_file` | **[EXPERIMENTAL]** Download a file the professor attached to a graded attempt |
| `blackboard_raw_api` | Any other Blackboard endpoint |

## Mi Mundo UPN

Use the 19 `upn_*` tools for portal academic and administrative reads. Reuse the existing UPN session; local explicit login is `campus login --university upn-pe`, while `campus login` keeps UPC as default. A session from another university must fail rather than switch accounts automatically. The full CLI/MCP list is in the local, unversioned `docs/mi-mundo-upn.md`.

- `upn_get_profile` supplies the declared cycle and current career. Neither this profile nor a single registered program establishes past career changes.
- Resolve courses with `upn_list_courses` before `upn_get_grades`, `upn_get_attendance` or `upn_get_course_schedule`. UPN course codes are not Blackboard IDs. Preserve raw `00` values with publication status unknown; do not invent a final posted grade.
- Use the weekly/period schedule, academic history, registered programs, academic record and calendar tools for their respective sources. Banner remains UPC-specific.
- Services/documents/procedures tools list published information. External service links do not prove access to those portals; listing a PDF does not mean its content was read. Visible procedure buttons do not establish eligibility.
- `upn_get_procedure_details` reads published study-certificate conditions, price and delivery time, without creating a preview. Requests, letters, enrollment-document availability and notices are reads only. Do not create applications, pay, download state-changing procedure documents or mark notifications as read through a raw endpoint.
- The hosted relay uses the actual account-bound connection university and sends an opaque SSO grant to its worker. Portal errors must not revoke or replace the student's Blackboard/Banner connection. No user-selected student code or arbitrary URL is accepted.

## Mi UPC (UPC)

Usa `miupc_*` para matrícula, notas, horarios, inasistencias, avance, pagos y trámites con la sesión UPC guardada. Consulta **ambas** `miupc_list_procedure_requests` y `miupc_list_legacy_procedure_requests` al revisar solicitudes: son sistemas separados. No afirmar que no hay trámites porque una sola bandeja está vacía. `PROCEDE` no equivale a entregado. No deducir tardanzas de los totales de asistencia: el contador no está disponible. Catálogos, precios, requisitos y botones no prueban elegibilidad ni cupos. Mantén separados Mi UPC, historial oficial Banner y evaluación/retroalimentación Blackboard. La cobertura y los límites están en `docs/mi-upc.md`, documento local que no se versiona. Las 31 herramientas solo leen; no crean solicitudes, vistas previas, pagos ni reservas.
