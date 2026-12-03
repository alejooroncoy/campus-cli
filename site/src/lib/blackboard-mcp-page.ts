import rawBody from '../html/blackboard-mcp/index.html?raw';

// Shared by the visible page, its Markdown version and FAQ structured data.
export const blackboardMcpFaqs = [
  {question:'¿Qué es Blackboard MCP?', answer:'Blackboard MCP es una conexión mediante Model Context Protocol que permite a un asistente compatible consultar cursos, tareas, fechas, notas, anuncios y materiales de Blackboard UPC con tu autorización.'},
  {question:'¿Qué necesito para conectar Blackboard con mi IA?', answer:'Necesitas una cuenta de Campus, una sesión universitaria vigente y un asistente compatible con MCP. El acceso depende de las herramientas disponibles y del plan y cupo de tu cuenta. Los requisitos del asistente se consultan por separado.'},
  {question:'¿Blackboard MCP es gratis con Campus?', answer:'Campus Free permite probar el conector con el cupo de tu cuenta. Consulta los planes vigentes para ampliar tu acceso. Instalar el cliente de terminal no elimina los requisitos: en la versión 3.x las consultas también pasan por el relay y conservan el control de plan y cupo de Campus.'},
  {question:'¿Puedo conectar ChatGPT, Claude o Gemini?', answer:'Puedes usar un asistente que admita la conexión MCP de Campus y su autorización. Elige su guía de configuración y comprueba los requisitos de su plan. En los clientes que lo admiten puedes usar el servidor remoto sin instalar la CLI.'},
  {question:'¿Qué hago si mi sesión universitaria caducó?', answer:'Vuelve a conectar tu cuenta universitaria desde Campus. Si usas la terminal, ejecuta campus login para renovar la sesión. Un error de sesión no se resuelve creando otra cuenta.'},
  {question:'¿El conector envía tareas por mí?', answer:'El relay actual consulta Blackboard. Las entregas y los cambios de tus actividades se realizan en el Aula Virtual de tu universidad.'},
  {question:'¿Campus está afiliado a Blackboard o UPC?', answer:'Campus es un proyecto independiente y no está afiliado a Blackboard ni a UPC. El Aula Virtual y los sistemas de tu universidad siguen siendo las fuentes oficiales.'},
];

const marker = '__CAMPUS_BLACKBOARD_MCP_FAQ__';
if (!rawBody.includes(marker)) throw new Error('Falta el punto de inserción de las preguntas de Blackboard MCP.');
export const blackboardMcpBody = rawBody.replace(marker, blackboardMcpFaqs.map(({question, answer}) => `<h3>${question}</h3><p>${answer}</p>`).join('\n'));
