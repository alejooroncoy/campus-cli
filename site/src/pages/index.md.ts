import type { APIRoute } from "astro";
import rawBody from "../html/index.html?raw";
import { publicHomeText } from "../../feature-flags.mjs";
// Los ejemplos ilustrativos (la clase de UClass, los chats de muestra, los logos) son decorado:
// en Markdown se leerían como datos reales, así que quedan fuera.
const body = publicHomeText(rawBody);
import { htmlToMarkdown } from "../lib/html-to-markdown";

/**
 * The Markdown twin of the homepage.
 *
 * It is the page most likely to be fetched when someone asks an assistant what
 * Campus is, and it was the last one without a plain-text version: the answer
 * came from whatever the crawler managed to pull out of a page built around a
 * diagram and a pricing block.
 */
export const GET: APIRoute = () => {
  const markdown = [
    "# Campito: tu universidad, dentro de tu IA",
    "",
    "> Conecta tu universidad con ChatGPT, Claude o Gemini. Un mes gratis desde que conectas tu universidad; después S/15 al mes en Perú o US$5 al mes en otros países, sin renovación automática.",
    "",
    "Fuente: https://campuscli.com/",
    "Guía para conectar Moodle (beta pública) o Blackboard sin instalar nada en ChatGPT, Claude o Gemini https://campuscli.com/conectar/",
    "Blackboard UPC: https://campuscli.com/blackboard-upc/",
    "Campus CLI: https://campuscli.com/campus-cli/",
    "Opiniones de profesores: https://campuscli.com/profes/",
    "Texto completo del sitio: https://campuscli.com/llms-full.txt",
    "",
    "---",
    "",
    htmlToMarkdown(body),
  ].join("\n");

  return new Response(`${markdown.trimEnd()}\n`, {
    headers: {
      // Without an explicit type the file downloads instead of being read, and
      // the site sends X-Content-Type-Options: nosniff, so nothing recovers it.
      "content-type": "text/markdown; charset=utf-8",
    },
  });
};
