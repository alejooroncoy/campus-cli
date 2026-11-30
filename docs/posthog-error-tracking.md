# Errores de Campus

Panel operativo: [Campus — Errores y fallos](https://us.posthog.com/project/539784/dashboard/2430769).
Incluye pruebas e internos. Las series son señales y no se suman como errores
únicos: un fallo puede producir un evento MCP, un fallo del flujo y una excepción.

El navegador usa el cliente existente y `/c-events` para enviar `$exception`.
Recoge `error`, `unhandledrejection` y los fallos controlados que ya emiten
`campus_flow_failed`. Conserva la identidad, sesión, categoría de página y paso.
La cola y `before_send` reconstruyen la lista de excepciones con un contrato
cerrado; no aceptan mensajes ni listas de excepciones arbitrarias.

No se exportan mensajes, valores de promesas, URLs con parámetros, texto del DOM
ni contenido académico. Las trazas conservan únicamente archivo JS compilado
del mismo origen bajo `/_astro`, línea y columna. Sin mapas de fuentes subidos,
esas posiciones corresponden al archivo compilado. No se activa Session Replay.

Los errores anteriores que no se capturaron no pueden reconstruirse. El código
no observa fallos anteriores a la carga de la analítica ni errores que otro
componente absorbe sin emitir el evento del flujo. `captureException` permite
registrar esos límites de manera explícita cuando se incorporen.

Verificación: `npm run test:analytics`, `npm run test:analytics:transport`,
`npm run check` y build. La prueba de errores usa Chromium y el SDK reales con
toda la ingestión interceptada localmente; no envía errores sintéticos al proyecto.
