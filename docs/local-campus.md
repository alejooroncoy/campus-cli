# Decisión: Campus local gratuito y Campus Plus conectado

## Política del producto

Quien descarga Campus de GitHub o npm y lo ejecuta en su propio equipo puede usar el motor local gratuitamente. Necesita una cuenta Campus y una sesión universitaria verificada y guardada en el vault; no necesita suscripción. Las consultas universitarias locales no consumen el cupo de Campus Plus.

El relay ofrece 10 consultas gratuitas de prueba. Al agotarlas se puede seguir desde la CLI local o activar Plus. Campus Plus conserva la conexión hospedada, el acceso desde el celular mediante un asistente compatible, el asistente web y los demás beneficios conectados que ofrezca el plan vigente. Descargar el código no activa recursos del servicio hospedado. Las cuentas y los derechos de acceso de Plus se siguen verificando en el servidor.

La CLI local no expone un servidor HTTP público: MCP utiliza stdio. Quien instala el proyecto mantiene su equipo, navegador y sesiones. Los servicios externos configurados por esa persona mantienen sus propias condiciones y costos.

## Comandos y migración

- Local: `campus login`, `campus courses list`, `campus mcp`.
- Hospedado: `campus hosted login`, `campus hosted courses list`, `campus hosted mcp`.
- MCP local: argumentos `["mcp"]`.
- MCP hospedado: argumentos `["hosted", "mcp"]`.
- El endpoint remoto `https://mcp.campuscli.com/mcp` sigue funcionando con OAuth y el plan de la cuenta.
- El login compartido pide consentimiento y guarda la misma sesión en el vault y en la PC. Activar Plus o usar el conector hospedado no requiere repetir la conexión universitaria.
- La cuenta, la autorización OAuth y la conexión del vault se comparten entre el modo local y el hospedado.
- Mendeley local: `campus-mendeley-connect`, con las credenciales de una aplicación propia. Hospedado: `campus-mendeley-connect --hosted`.

La CLI 3.0 solo usaba el relay. Desde 3.3, quien quiera conservar ese comportamiento debe agregar `hosted` a sus comandos y a la configuración MCP.

## Verificación de la separación

Las pruebas deben demostrar que el catálogo local y una consulta universitaria funcionan con cuenta Campus y sesión en el vault, sin consumir consultas hospedadas, que el paquete instalado sin dependencias de desarrollo incluye el motor local, que el cupo de 10 consultas hospedadas se reserva de forma atómica y que el modo hospedado conserva sus errores de autorización/pago y su catálogo remoto. Las entregas locales conservan la confirmación directa del estudiante.

## Borrador para X

Un amigo que usa Campus en su PC me pidió que volviera a ser gratis.

Tomé esa decisión: el uso local de GitHub será gratuito. Campus Plus mantendrá la conexión hospedada, el acceso desde el celular y los beneficios conectados.

Ahora estoy implementando esa separación.

## Validación comercial

Ya hay compradores pagando S/10. La apertura del motor local se plantea como una prueba comercial: conservar el valor del servicio conectado y medir renovaciones, uso de la CLI y activación de Plus. No se asume que cada usuario gratuito se convertirá en comprador.

El conector hospedado tiene 10 consultas de prueba. La web conserva sus 25 consultas de bienvenida; las lecturas gratuitas del MCP también descuentan ese saldo compartido, además de estar sujetas al máximo de 10 del conector. El código local no reserva ninguna de esas consultas.

Antes de anunciar la disponibilidad pública, publicar la versión 3.3 y desplegar los cambios de cuota en el relay y en Campus Profes. Los cambios en este checkout no alteran por sí solos los servicios desplegados.
