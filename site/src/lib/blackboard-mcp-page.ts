import rawBody from '../html/blackboard-mcp/index.html?raw';

// Shared by the visible page, its Markdown version and FAQ structured data.
export const blackboardMcpFaqs = [
  {question:'¿Qué es Blackboard MCP?', answer:'Blackboard MCP conecta Blackboard Learn con un asistente mediante Model Context Protocol. Campus permite consultar cursos, tareas, fechas, notas, anuncios y materiales con tu sesión universitaria.'},
  {question:'¿Qué necesito para conectar Blackboard con mi IA?', answer:'Necesitas una cuenta Campus, una sesión universitaria vigente y un asistente compatible. Para ejecutarlo en tu equipo, instala Node.js 22.13 o superior. Para conectarte al servidor remoto, comprueba que tu asistente admita MCP con OAuth.'},
  {question:'¿Blackboard MCP es gratis con Campus?', answer:'El servidor MCP local es gratuito con una cuenta Campus y una sesión universitaria verificada. El servidor remoto incluye 10 consultas de prueba y después requiere Campus Plus.'},
  {question:'¿Puedo conectar ChatGPT, Claude o Gemini?', answer:'Puedes usar un asistente que admita la conexión MCP de Campus y su autorización. Elige su guía de configuración y comprueba los requisitos de su plan. En los clientes que lo admiten puedes usar el servidor remoto sin instalar la CLI.'},
  {question:'¿Qué hago si mi sesión universitaria caducó?', answer:'Vuelve a conectar tu cuenta universitaria desde Campus. Si usas la terminal, ejecuta campus login para renovar la sesión. Un error de sesión no se resuelve creando otra cuenta.'},
  {question:'¿El conector remoto envía tareas por mí?', answer:'El servicio hospedado solo consulta Blackboard. En el modo local, una entrega o escritura sensible requiere tu confirmación directa y un cliente compatible con esa confirmación.'},
  {question:'¿Campus está afiliado a Blackboard o UPC?', answer:'Campus es un proyecto independiente y no está afiliado a Blackboard ni a UPC. El Aula Virtual y los sistemas de tu universidad siguen siendo las fuentes oficiales.'},
];

const marker = '__CAMPUS_BLACKBOARD_MCP_FAQ__';
if (!rawBody.includes(marker)) throw new Error('Falta el punto de inserción de las preguntas de Blackboard MCP.');
export const blackboardMcpBody = rawBody.replace(marker, blackboardMcpFaqs.map(({question, answer}) => `<h3>${question}</h3><p>${answer}</p>`).join('\n'));
