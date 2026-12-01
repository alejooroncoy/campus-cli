# Correcciones de SEO y campaña de reseñas — 1 de diciembre de 2026

Implementación sobre `origin/main` en una rama aislada. No incorpora las modificaciones pendientes del checkout antiguo.

## Sitio

- Las siete herramientas y su directorio tienen categorías de analítica propias, con rutas cerradas. Se registran inicio, resultado válido, validación fallida y copia cuando corresponden; no se exportan notas, créditos, nombres de cursos ni datos del formulario.
- La calculadora conserva el promedio por créditos y añade el modo de nota de un curso por porcentajes. Estos deben sumar 100 %; una evaluación con nota cero cuenta. El resultado se invalida al editar o eliminar una fila. Es una simulación, sin aplicar reglas institucionales de redondeo.
- Un resultado válido ofrece consultar las notas publicadas con Campus y explica la cuenta/conexión/plan necesarios. Las páginas de herramientas ofrecen un siguiente paso relacionado con el curso.
- Las guías de MCP, los seis clientes, CLI, ChatGPT y Blackboard UPC explican el contrato 3.x: login local con consentimiento, sesión cifrada en Campus, consultas en el servicio y controles de plan/cupo. Se reemplaza `@2.0.0` por `@3`; npm publicaba 3.2.1 al verificar. Codex usa TOML. Se eliminan promesas actuales de entregas por el relay.
- Formato APA tiene un título y una respuesta inicial centrados en Word; las guías de figuras y tesis enlazan al formato y entre sí. El contenido de las reglas APA no se amplía en esta corrección.
- Los directorios de profesores invitan a elegir un profesor para compartir una experiencia. La ficha tiene una acción explícita para escribir. El formulario registra acceso, revisión y recepción; solo la confirmación del estudiante envía la reseña.
- El aviso de privacidad describe las métricas nuevas, la atribución de primera entrada y las invitaciones por correo.

## Indexación revisada

Se identificaron los tres casos pendientes del diagnóstico:

| Caso de Search Console | URL | Resultado |
|---|---|---|
| Otro 4xx | `https://mcp.campuscli.com/v1/auth/google/callback` | Callback de autenticación; no debe convertirse en página pública indexable. No se ejecutó el callback. |
| Error de redirección | `https://campuscli.com/upc-compra-ucal` | El navegador ya llega a `/upc-compra-ucal/` y muestra la página correcta. Es un registro histórico; no se añadió otra redirección. |
| 404 | `https://mcp.campuscli.com/` | Raíz del servicio MCP, no una página de contenido del sitio. No se cambió el servidor de autenticación para forzar su indexación. |

Se conservan los `noindex` de formularios y de fichas sin comentarios suficientes. No se ha solicitado indexación masiva ni se han eliminado esos controles.

## Campaña por universidad

El usuario pidió correo a cuentas actuales cuya universidad sea conocida y tenga reseñas disponibles. La selección usa la base de Campus, no los perfiles de PostHog: estos no incluyen universidad ni correo y su canal de envío no está configurado. Se usa el proveedor existente Resend, con `campuscli.com` verificado y sin modificar dominios o permisos.

Condiciones: identidad Campus vinculada, cuenta verificada, universidad confirmada (`university_source='declarado'`), correo válido, cuenta no bloqueada, audiencia cliente y catálogo de profesores existente. La confirmación es la del perfil: no se presenta como matrícula verificada institucionalmente. Solo se admiten las cinco rutas de universidades que soporta el formulario. Se excluyen correos con universidades contradictorias y se deduplican direcciones. No se usa la lista de avisos de UCAL.

Selección inicial: UPC 21, UPN 2, Universidad de Lima 2, Palermo 2, UCV 0. Las bajas de Resend se respetan sin reactivar contactos; el envío usa segmentos separados de las listas generales existentes.

| Universidad | Campaña compartida | Destino |
|---|---|---|
| UPC | `2026120101` | `/profes/upc/` |
| UPN | `2026120102` | `/profes/upn/` |
| Universidad de Lima | `2026120103` | `/profes/ulima/` |
| Palermo | `2026120104` | `/profes/palermo/` |
| UCV | `2026120105` | `/profes/ucv/`, sin destinatarios iniciales |

Asunto: «¿Cómo te fue con tus profes? · [universidad]». El correo pregunta cómo explica y evalúa el docente, invita a compartir experiencias buenas, regulares o malas, explica cómo revisar/confirmar y que el nombre no se muestra, e incluye el enlace de baja de Resend. No ofrece incentivos por puntuaciones ni genera reseñas.

`site/scripts/review-campaign.mjs` genera HTML/texto y un resumen sin correos personales. Por defecto solo consulta y prepara archivos. `--create-drafts` crea segmentos y borradores; no permite enviar. Su registro local permite continuar sin duplicar borradores. Los IDs de campaña se comparten por universidad, nunca por destinatario.

Los borradores, filtros aplicados y estados del proveedor se conservan en `output/review-campaign-2026-12-01/`. El estado final de publicación/envío se registra por separado después de comprobarlo; este documento no es prueba de un envío.

## Validación

Analítica y transporte real del SDK, con solicitudes interceptadas localmente; 50 pruebas de fichas públicas; suite de aplicación; build y comprobación de Astro; recorrido de calculadora y de reseña en memoria. La nueva prueba de navegador comprueba créditos, nota cero, suma de porcentajes, estado obsoleto, privacidad de eventos, anchos de 320/390/768/1280 px y que revisar no publique antes de confirmar. El CI ejecuta esta prueba tras instalar Chromium.

No se publicaron reseñas de prueba ni se modificaron notas académicas. Las métricas posteriores a la publicación permiten evaluar el resultado; no garantizan mejoras de posiciones ni de conversión.

El CI inicial falló dos veces al descargar fuentes de `archive.ubuntu.com`, antes de ejecutar las pruebas de navegador. El trabajo usa ahora la imagen oficial `mcr.microsoft.com/playwright:v1.64.1-noble`, con sus bibliotecas de sistema incluidas. Conserva la instalación de los navegadores de cada lockfile y todos los checks; no omite las pruebas ni cambia el flujo protegido de producción.
