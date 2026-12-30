/**
 * Dos cosas que hay que decidir antes de servir el archivo estático: el alta para quien entra a
 * /app/ sin sesión, y la negociación de contenido para las versiones en Markdown.
 *
 * Todo /app/ es con cuenta. Sin la cookie de sesión se responde desde aquí con un salto a /empezar/,
 * sin llegar a pintar la app ni contar una visita. Solo se mira que la cookie exista: si está vencida,
 * lo resuelve AccountGate en el navegador, y los datos los protege la API.
 *
 * Solo salta aquí una URL sin parámetros o con `utm_*`. Con cualquier otro (baja, ref, pregunta,
 * ai_client...) la página tiene que llegar a leerlo, así que decide AccountGate como antes.
 *
 * Markdown:
 * Cada página con index.md lo anuncia con <link rel="alternate">, y vercel.json intenta
 * responder `Accept: text/markdown` con una reescritura. Esa reescritura nunca se aplica a
 * una página que existe como archivo estático, porque el sistema de archivos gana sobre
 * `rewrites`. El Routing Middleware corre antes, así que hace lo que la reescritura no puede.
 *
 * Para que cueste lo mínimo:
 * - El matcher de vercel.json lista solo las rutas que tienen index.md (una prueba lo verifica
 *   contra src/pages), además de /app/. El resto del sitio nunca invoca este código.
 * - No consulta la red: la cookie viene en la petición y cada ruta de Markdown tiene su gemelo.
 * - Un navegador (que no pide Markdown) sale en la primera comparación.
 */

/** Las dos respuestas posibles del middleware, escritas como lo hacen `next()` y `rewrite()` de @vercel/functions. */
const next = () => new Response(null, { headers: { "x-middleware-next": "1" } });
const rewrite = (destination: URL) =>
  new Response(null, { headers: { Vary: "Accept", "x-middleware-rewrite": destination.href } });

/** Ruta de página hecha solo de segmentos con letras, dígitos, `_` y `-`, cada uno seguido de `/`. */
const PAGE_PATH = /^\/(?:[a-z0-9_-]+\/)*$/i;

/** Calidad de un tipo de medio en un Accept, o 0 si no aparece. Los comodines no cuentan. */
const quality = (accept: string, type: string) => {
  let best = 0;
  for (const raw of accept.split(",")) {
    const [media, ...params] = raw.split(";").map((part) => part.trim().toLowerCase());
    if (media !== type) continue;
    const q = params.find((param) => param.startsWith("q="));
    const value = q === undefined ? 1 : Number.parseFloat(q.slice(2));
    best = Math.max(best, Number.isFinite(value) ? value : 0);
  }
  return best;
};

/** Markdown solo cuando se acepta explícitamente y no queda por debajo de HTML. */
export const prefersMarkdown = (accept: string) => {
  if (!accept.toLowerCase().includes("text/markdown")) return false;
  const markdown = quality(accept, "text/markdown");
  return markdown > 0 && markdown >= quality(accept, "text/html");
};

/**
 * Páginas que no existen como HTML estático: las arma una función. Su carpeta solo
 * guarda el index.md, y sin esto Vercel le sirve ese Markdown también a un navegador.
 */
const FUNCTION_PAGES: Record<string, string> = { "/blackboard-chatgpt/": "/api/blackboard-chatgpt" };

/** La pone campus-profes al iniciar sesión (Path=/, HttpOnly). */
const SESSION_COOKIE = "campus_matricula";
const APP_PATH = /^\/app(?:\/|$)/;

const hasSession = (request: Request) =>
  (request.headers.get("cookie") ?? "").split(";").some((part) => {
    const [name, value] = part.trim().split("=");
    return name === SESSION_COOKIE && Boolean(value);
  });

const onlyCampaign = (url: URL) => [...url.searchParams.keys()].every((key) => key.startsWith("utm_"));

/** A /empezar/ con la misma atribución de campaña. */
const signUp = (url: URL) => {
  const target = new URL("/empezar/", url);
  target.search = url.search;
  return new Response(null, { status: 307, headers: { Location: target.href, "Cache-Control": "no-store" } });
};

export default function proxy(request: Request) {
  const url = new URL(request.url);
  const read = request.method === "GET" || request.method === "HEAD";
  if (APP_PATH.test(url.pathname)) {
    return read && onlyCampaign(url) && !hasSession(request) ? signUp(url) : next();
  }
  const markdown = read && prefersMarkdown(request.headers.get("accept") ?? "");
  if (!markdown) {
    const page = FUNCTION_PAGES[url.pathname];
    if (!page) return next();
    const target = new URL(url);
    target.pathname = page;
    return rewrite(target);
  }
  if (!PAGE_PATH.test(url.pathname)) return next();
  const twin = new URL(url);
  twin.pathname = `${url.pathname}index.md`;
  twin.search = "";
  return twin.origin === url.origin ? rewrite(twin) : next();
}
