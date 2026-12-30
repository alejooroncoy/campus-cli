# Contribuir a Campus

¿Tu universidad usa Blackboard? Puedes pedir soporte sin programar o ayudar a adaptarlo con un PR. También recibimos correcciones y mejoras a la documentación.

## Pedir soporte para otra universidad

Primero [busca si ya hay una solicitud](https://github.com/alejooroncoy/campus-cli/issues). Si existe, añade allí la información que falte. Si no, [abre el formulario de soporte](https://github.com/alejooroncoy/campus-cli/issues/new?template=university-support.yml).

Incluye el nombre de la universidad, país, enlace público al aula virtual y qué necesitas consultar o qué falla. Si lo sabes, explica cómo entras: Microsoft, Google, formulario de Blackboard u otro sistema. No necesitas instalar Campus ni entregar acceso a tu cuenta para pedir soporte.

Los issues y PR son públicos. No incluyas contraseñas, cookies, tokens, archivos de sesión, códigos de estudiante, notas ni información de compañeros. Si adjuntas una captura o un error, elimina esos datos antes. Para vulnerabilidades, sigue [SECURITY.md](SECURITY.md).

## Enviar un PR

Al enviar un PR confirmas que puedes aportar ese código y autorizas a Alejandro Oroncoy a distribuirlo bajo [PolyForm Shield 1.0.0](LICENSE) y a cambiar su licencia en el futuro, incluida una licencia comercial. No cedes tu autoría.

1. Haz un fork del repositorio y crea una rama para tu cambio.
2. Instala las dependencias y compila:

   ```bash
   npm ci
   npm run build
   ```

3. Implementa un cambio acotado. Si agregas compatibilidad con una universidad, incluye pruebas con datos ficticios; no subas sesiones ni respuestas privadas de alumnos.
4. Para cambios de código, ejecuta:

   ```bash
   npm test
   npm pack --dry-run
   ```

5. Abre un PR desde tu fork hacia `main`. Explica qué problema resuelve, enlaza el issue si existe e indica cómo lo comprobaste y qué sigue pendiente. Para una universidad nueva, incluye su nombre, país, URL y el flujo de login utilizado. Los cambios solo de documentación no necesitan pruebas nuevas: comprueba los enlaces y la vista previa de Markdown.

## Dónde empezar para integrar Blackboard

| Parte | Archivo |
| --- | --- |
| Universidades, origen y URL de login del cliente local | [`src/providers/blackboard/universities.ts`](src/providers/blackboard/universities.ts) |
| Captura del login universitario y catálogo del CLI | [`src/relay/local-login.ts`](src/relay/local-login.ts) |
| Cuenta Campus y conexión local verificada | [`src/local-connection.ts`](src/local-connection.ts) |
| Aislamiento de universidades, cookies y URLs | [`tests/universities.test.ts`](tests/universities.test.ts) |
| Login, consentimiento y contrato con el relay | [`tests/relay-local-login.test.ts`](tests/relay-local-login.test.ts) |
| Uso local gratuito y separación del modo hospedado | [`tests/local-campus.test.ts`](tests/local-campus.test.ts) |

Estos son puntos de entrada, no una lista suficiente de cambios para cualquier universidad. El inicio de sesión y la configuración de Blackboard pueden variar. Los portales propios de UPC o UPN no se habilitan en otra universidad por compartir Blackboard.

Agregar una universidad al código público no basta para habilitarla en Campus: el relay también debe admitirla, verificar la sesión y guardarla en el vault. El equipo de Campus coordina esa parte al revisar la integración. El PR debe conservar la cuenta Campus obligatoria, el consentimiento y la separación de sesiones por cuenta, universidad y endpoint. Nunca debe cambiar de universidad ni pasar al modo hospedado automáticamente ante un error.
