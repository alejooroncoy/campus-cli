import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PurgeCSS } from 'purgecss';
import { transform } from 'esbuild';

// Inline the homepage stylesheets so first paint does not wait for CSS requests.
// The shared sheet is purged against the final HTML, including build-time feature
// flags; page sheets are only minified. Other pages keep the linked stylesheets.
export async function optimizeHomeStyles(root) {
  const pagePath = new URL('index.html', root);
  let html = await readFile(pagePath, 'utf8');
  const links = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].map(([tag]) => ({ tag, href: tag.match(/href="([^"]+)"/)?.[1] }));
  if (!links.some(({ href }) => href === '/campito-home.css' || href === '/styles.min.css')) throw new Error('Homepage stylesheet link is missing.');
  let originalBytes = 0;
  let optimizedBytes = 0;
  for (const { tag, href } of links) {
    if (!href?.startsWith('/')) continue;
    // Root-relative sheets resolve url() against "/", the same as the homepage.
    const source = await readFile(new URL(`.${href.split('?')[0]}`, root), 'utf8');
    let css = source;
    if (href === '/styles.min.css') {
      const [result] = await new PurgeCSS().purge({
        content: [{ raw: html, extension: 'html' }],
        css: [{ raw: source }],
        // These states are applied by the shared navigation/reveal script.
        safelist: ['js', 'is-scrolled', 'is-visible'],
      });
      css = result.css;
    }
    const { code } = await transform(css, { loader: 'css', minify: true });
    originalBytes += Buffer.byteLength(source);
    optimizedBytes += Buffer.byteLength(code);
    html = html.replace(tag, () => `<style>${code.trim()}</style>`);
  }
  await writeFile(pagePath, html);
  return { originalBytes, optimizedBytes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log('Homepage inlined CSS:', await optimizeHomeStyles(new URL('../dist/', import.meta.url)));
}
