/**
 * Builds the self-contained root index.html from the editable files in src/.
 *
 * The output has no external stylesheet or script requests, which means it
 * renders and runs even when opened straight from disk or inside a preview
 * pane that only loads index.html itself.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, '..');

export const STYLE_MARKER = '<!-- inject:styles -->';
export const SCRIPT_MARKER = '<!-- inject:scripts -->';

/** Order matters: each script adds to or consumes the CubeTimer namespace. */
export const SCRIPT_FILES = Object.freeze([
  'js/time-format.js',
  'js/timer-engine.js',
  'js/app.js',
]);

/** Refuses asset contents that would terminate their inline HTML element early. */
function assertSafeForInlineTag(contents, closingTag, sourceName) {
  if (new RegExp(`</${closingTag}`, 'i').test(contents)) {
    throw new Error(`src/${sourceName} contains "</${closingTag}", which cannot be inlined safely.`);
  }
}

/**
 * Renders the final HTML without touching disk.
 *
 * @param {{ rootDir?: string }} [options]
 * @returns {Promise<string>} Complete, self-contained index.html contents.
 */
export async function renderIndexHtml({ rootDir = DEFAULT_ROOT } = {}) {
  const srcDir = path.join(rootDir, 'src');
  const readSrc = (relativePath) => readFile(path.join(srcDir, relativePath), 'utf8');

  const [template, styles, ...scripts] = await Promise.all([
    readSrc('index.html'),
    readSrc('styles.css'),
    ...SCRIPT_FILES.map(readSrc),
  ]);

  if (!template.includes(STYLE_MARKER)) {
    throw new Error(`src/index.html is missing the style marker: ${STYLE_MARKER}`);
  }
  if (!template.includes(SCRIPT_MARKER)) {
    throw new Error(`src/index.html is missing the script marker: ${SCRIPT_MARKER}`);
  }

  assertSafeForInlineTag(styles, 'style', 'styles.css');
  scripts.forEach((source, index) => {
    assertSafeForInlineTag(source, 'script', SCRIPT_FILES[index]);
  });

  const styleBlock = `<style>\n${styles.trimEnd()}\n</style>`;

  const scriptBlocks = scripts
    .map((source, index) => {
      const sourceName = SCRIPT_FILES[index];
      return `<!-- Source: ${sourceName} -->\n<script>\n${source.trimEnd()}\n</script>`;
    })
    .join('\n\n');

  // Function replacements prevent "$&"-style patterns in source code from
  // being interpreted as special replacement tokens by String.prototype.replace.
  return template
    .replace(STYLE_MARKER, () => styleBlock)
    .replace(SCRIPT_MARKER, () => scriptBlocks);
}

/**
 * Writes the rendered page to <rootDir>/index.html.
 *
 * @param {{ rootDir?: string }} [options]
 * @returns {Promise<string>} The HTML that was written.
 */
export async function build({ rootDir = DEFAULT_ROOT } = {}) {
  const html = await renderIndexHtml({ rootDir });
  await writeFile(path.join(rootDir, 'index.html'), html, 'utf8');
  return html;
}

// Only build automatically when this file is run directly (e.g. `npm run build`).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await build();
    console.log('Built index.html from src/.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
