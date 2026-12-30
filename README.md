# campus-cli

[![npm version](https://img.shields.io/npm/v/campus-cli.svg)](https://www.npmjs.com/package/campus-cli)

Conecta tu universidad con tu terminal o asistente de IA. **Campus local vuelve a ser gratuito y con el código disponible.** Puedes ejecutarlo en tu PC con tu propia sesión universitaria, con cuenta Campus obligatoria y sesión sincronizada al vault, sin suscripción ni cupos de consultas locales de Campus.

Campus es una integración no oficial. Blackboard, UPC y UPN no patrocinan este proyecto. La primera integración con Moodle corresponde a UPB Virtual (Bolivia).

**¿Tu universidad usa Blackboard?** Puedes agregar su aula virtual desde [Campus](https://campuscli.com), también si tiene dominio propio. Si la conexión falla, [pide soporte con un issue](https://github.com/alejooroncoy/campus-cli/issues/new?template=university-support.yml). Si quieres ayudar a adaptarlo, [los PR también son bienvenidos](CONTRIBUTING.md).

## Local gratuito y Campus Plus

| | Campus local | Campus Plus hospedado |
| --- | --- | --- |
| Dónde se ejecuta | En tu equipo | En los servidores de Campus |
| Acceso | Gratis, con cuenta Campus y sesión universitaria sincronizada al vault | Cuenta Campus y condiciones de su plan |
| Terminal y MCP de escritorio | `campus …` y `campus mcp` | `campus hosted …` y `campus hosted mcp` |
| Celular y asistentes con MCP remoto | El servidor stdio local requiere tu equipo y un cliente local compatible | Conexión hospedada desde asistentes compatibles, incluido el celular |
| Configuración y mantenimiento local | A cargo de quien lo instala | Conexión gestionada por Campus |
| Asistente web y beneficios conectados | No se incluyen al instalar la CLI | Se mantienen según el plan vigente |

El modo local consulta directamente los sistemas universitarios. Campus no cobra esas consultas ni les aplica el cupo del relay; siguen vigentes los límites de la universidad y los costos o condiciones de tu asistente de IA y de proveedores externos que configures. Campus Plus mantiene su servicio hospedado y sus beneficios: [ver Campus](https://campuscli.com).

## Instalación y login local

Requiere Node.js 22.13 o superior y un navegador para el login universitario.

```bash
npm install -g campus-cli@3.6.4
campus login
campus courses list --json
```

También puedes ejecutar el código de GitHub:

```bash
git clone https://github.com/alejooroncoy/campus-cli.git
cd campus-cli
npm ci
npm run build
node run.js login
node run.js courses list --json
```

`campus login` abre Playwright en tu equipo para iniciar sesión y completar MFA. Guarda la sesión universitaria y el perfil del navegador localmente en `~/.blackboard-cli`. Primero autoriza tu cuenta Campus. Con tu consentimiento, envía solo las cookies universitarias al vault, que verifica la identidad y las guarda cifradas. Conserva una copia local verificada para ejecutar las consultas en tu equipo. No envía contraseñas ni cookies de Microsoft o Google. Playwright utiliza un navegador local y puede instalar Chromium si falta.

UPC es la universidad predeterminada. Para UPN:

```bash
campus login --university upn-pe
campus upn profile
campus upn courses
```

Las sesiones locales anteriores se pueden reutilizar mientras sean válidas. Si vencen, ejecuta `campus login` con tu universidad. Una sesión de otra universidad no autoriza consultar sus portales.

## Conectar Moodle por URL

### Desde ChatGPT, sin instalar la CLI

Al conectar [Campus](https://campuscli.com/app/copilot/) desde ChatGPT, inicia sesión en Campus. Elige «¿No está tu institución?», pega el enlace público de entrada a Moodle (termina en `/login/index.php`) y selecciona tu país. Verifica el dominio y la ruta antes de iniciar sesión en el navegador temporal. Al terminar, vuelve a ChatGPT y pide tus cursos.

Si ya usas Campus, pide agregar tu universidad con el enlace y el país. Para renovar el acceso, pide «Reconectar Moodle» y abre el enlace privado de Campus. Nunca escribas tu contraseña en el chat. El acceso desde ChatGPT dura hasta ocho horas. Tu universidad puede pedirte volver a entrar antes. Si ya hay otra universidad vinculada a tu cuenta, Campus conserva esa conexión.

### Desde la terminal

Usa el enlace público de acceso y el país de tu universidad en formato ISO de dos letras. Por ejemplo, para [UPB Virtual](https://www.upbvirtual.net/upbvirtual/login/index.php) en Bolivia puedes ejecutar lo siguiente con una versión del relay que admita el alta por URL.

```bash
campus login --university-url https://www.upbvirtual.net/upbvirtual/login/index.php --country BO
campus whoami
campus status
campus courses list --json
```

Usa el campo `id` de uno de los cursos en los siguientes comandos.

| CLI | Herramienta MCP | Resultado |
| --- | --- | --- |
| `campus whoami` | `moodle_whoami` | Identidad de Moodle |
| `campus courses list` | `moodle_list_courses` | Cursos, fechas y progreso disponible |
| `campus courses contents <id>` | `moodle_list_contents` | Secciones, actividades y enlaces publicados |
| `campus assignments list <id>` | `moodle_list_assignments` | Tareas de tipo `assign`, fecha de entrega en UTC y estado |
| `campus courses grades <id>` | `moodle_get_grades` | Notas, rango, peso, porcentaje y comentarios visibles |

Para cursos puedes usar `--classification inprogress`, `past`, `future` o `all`. Si recibes `nextOffset`, sigue con `--offset` y ese valor hasta obtener `null`. Para consultar el servicio hospedado agrega `hosted` después de `campus`. Si cambias de universidad, reinicia el cliente MCP local para actualizar sus herramientas.

Después de autenticar tu cuenta Campus, el relay busca el sitio en el catálogo o lo incorpora sin publicarlo. También puedes agregar la dirección desde «Agrega tu universidad». La CLI muestra el código asignado. Confirma que el dominio y la ruta son los que usas habitualmente y completa el acceso en el navegador.

Moodle usa una ventana temporal. Con tu consentimiento, Campus transfiere solo la cookie de sesión de Moodle al vault y conserva una copia local ligada a tu cuenta y al relay. La sesión dura como máximo dos horas. Si Moodle la cierra antes, repite `campus login --university <código>`. Campus no guarda tu contraseña.

Campus comprueba el sitio y la ruta de instalación. En ChatGPT también admite accesos institucionales compatibles mediante Microsoft, Google y proveedores configurados por Campus. Algunas universidades restringen el navegador remoto o personalizan sus informes y pueden requerir ajustes. Encontrar la página de acceso no demuestra que todas las consultas estén disponibles.

La integración es de solo lectura. Permite identificar materiales por su enlace. La descarga de archivos, los intentos de cuestionarios y los envíos quedan fuera de esta versión. Las actividades de Turnitin y los cuestionarios pueden aparecer en los contenidos sin figurar en la tabla de tareas.

## CLI local

```bash
campus whoami
campus status --json
campus courses list --json
campus courses contents <courseId> --parent <contentId> --json
campus courses grades <courseId> --json
campus assignments list <courseId> --pending --json
campus assignments feedback <courseId> --json
campus messages --course <courseId> --json
campus miupc courses
campus miupc grades --course <courseCode>
campus tools list
campus tools call blackboard_get_course --args '{"courseId":"_100004_1"}'
campus api GET /learn/api/public/v1/users/me
campus logout
```

Las herramientas locales incluyen Blackboard, Banner, Mi UPC, Mi Mundo UPN, transcripciones UPC Class e investigación académica. Los proveedores externos y Mendeley pueden requerir configuración propia; consulta [investigación académica](docs/academic-research.md). Las funciones exclusivas de un host, como la guía APA 7 con autorización de cuenta, no se activan por instalar la CLI.

Mi UPC y UPN usan códigos distintos de los IDs de Blackboard. Consulta [Mi UPC](docs/mi-upc.md) y [Mi Mundo UPN](docs/mi-mundo-upn.md).

## MCP local gratuito

Después de `campus login`, configura un cliente MCP de escritorio:

```json
{
  "mcpServers": {
    "campus": {
      "command": "campus",
      "args": ["mcp"]
    }
  }
}
```

Desde el checkout puedes usar `node` como `command` y las rutas absolutas de `run.js` y el argumento `mcp`. El servidor se ejecuta por stdio en ese equipo. Las entregas y las escrituras sensibles de Blackboard requieren confirmación directa en un cliente con elicitación; no se aceptan automáticamente.

## Campus Plus hospedado

Para usar la conexión administrada desde la terminal o un cliente de escritorio, reutiliza el login ya realizado:

```bash
campus hosted courses list --json
campus hosted tools list
campus hosted mcp
```

Para MCP usa `"args": ["hosted", "mcp"]`. Los clientes compatibles con MCP remoto, incluido el uso desde el celular, pueden conectarse directamente a `https://mcp.campuscli.com/mcp` mediante OAuth.

El login hospedado pide autorización de tu cuenta Campus y consentimiento antes de enviar las cookies universitarias al relay. El servidor verifica la identidad, guarda la sesión cifrada y aplica el plan de la cuenta a las consultas hospedadas. El relay ofrece 10 consultas gratuitas de prueba; al agotarlas, puedes seguir gratis desde la CLI en tu PC o activar Campus Plus. La cuenta y la autorización son compartidas: la copia local queda ligada a la misma cuenta y sesión del vault. Cambiar al servicio hospedado o activar Plus no exige otro login universitario. Un error de pago, red o sesión en modo hospedado no cambia automáticamente al modo local.

Si ya usabas la CLI 3.0 con el relay, agrega `hosted` a los comandos y a los argumentos de tu configuración MCP. Tu autorización guardada del relay se conserva. Detalles y funciones conectadas en [la guía del modo hospedado](docs/relay-client.md).

## Descargas y privacidad

Las descargas MCP quedan bajo `~/Downloads/campus-cli` o `CAMPUS_DOWNLOAD_DIR`, en subdirectorios relativos, sin sobrescribir archivos. La CLI local conserva su opción de destino de descarga; el modo hospedado utiliza tickets temporales y su directorio protegido.

La analítica de uso se puede desactivar con `POSTHOG_DISABLED=1`. Registra nombres de comandos/herramientas y resultados operativos, nunca cursos, tareas, calificaciones ni cookies.

## Suma tu universidad

Queremos que Campus llegue a más universidades y países que usan Blackboard.

Agrega la URL pública de tu aula en Campus y usa el código de universidad resultante con `campus login --university <código>`. Se admiten Blackboard Classic y Ultra, con usuario y contraseña, SAML o acceso oficial mediante navegador (incluido OAuth/OIDC). El relay comprueba la identidad antes de guardar la conexión. Los permisos de cursos, materiales, tareas y notas se comprueban al usar cada función.

Algunas instituciones vinculan la sesión a una red, navegador o dispositivo administrado. Conservar el User-Agent puede ayudar, pero no elimina esas políticas: si Campus no puede verificar la sesión, el alta no se da por completada. Banner, Mi UPC, Mi Mundo UPN y grabaciones dependen de las integraciones disponibles para cada universidad.

- **Necesito ayuda para conectarlo:** [abre una solicitud de soporte](https://github.com/alejooroncoy/campus-cli/issues/new?template=university-support.yml) con el nombre de tu universidad, país, enlace público al aula virtual y lo que necesitas consultar o el error que encuentras. Puedes abrir el issue aunque todavía no hayas instalado Campus.
- **Quiero ayudar a adaptarlo:** [lee la guía para contribuir](CONTRIBUTING.md), haz un fork y envía un PR a `main` con el cambio, los pasos para comprobarlo y las pruebas que ejecutaste.

No publiques contraseñas, cookies, tokens ni datos personales o académicos en issues, capturas o PR. La compatibilidad se confirma al probar cada universidad; pedir soporte o abrir un PR no la habilita automáticamente en el servicio de Campus.

## Desarrollo

```bash
npm ci
npm run build
npm test
npm pack --dry-run
```

La distribución incluye los proveedores locales y el cliente opcional del relay. El backend hospedado mantiene sus dependencias de núcleo versionadas y sus controles de acceso independientes.

Licencia [PolyForm Shield 1.0.0](LICENSE): puedes usar, modificar y compartir el código para cualquier fin que no sea ofrecer un producto que compita con Campus. Los nombres, logotipos y el personaje Campito tienen [todos los derechos reservados](TRADEMARKS.md). Las versiones hasta la 3.6.3 conservan la licencia ISC ([NOTICE.md](NOTICE.md)). Los términos del servicio hospedado son independientes de la licencia del código.
