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
export const README_MARKER = '<!-- inject:readme -->';

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Renders inline code and bold spans after escaping the surrounding text. */
function renderInline(text) {
  const codeSpans = [];
  const withPlaceholders = text.replace(/`([^`]+)`/g, (_, code) => {
    const index = codeSpans.push(`<code>${escapeHtml(code)}</code>`) - 1;
    return `\u0000${index}\u0000`;
  });

  return escapeHtml(withPlaceholders)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      (_, label, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
    )
    .replace(/\u0000(\d+)\u0000/g, (_, index) => codeSpans[Number(index)]);
}

/** Splits a Markdown table row into trimmed cell strings. */
function splitTableRow(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/**
 * Converts the small Markdown subset used by README.md into HTML for the
 * in-page About dialog. Keeping this at build time preserves the single-file,
 * offline-capable output without shipping a Markdown parser to the browser.
 */
export function renderReadmeHtml(markdown) {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = line.match(/^```(\S*)\s*$/);
    if (fence) {
      const codeLines = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test(lines[index])) {
        codeLines.push(lines[index]);
        index += 1;
      }
      index += 1;
      const languageClass = fence[1] ? ` class="language-${escapeHtml(fence[1])}"` : '';
      html.push(`<pre><code${languageClass}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      index += 1;
      continue;
    }

    if (/^\s*\|/.test(line) && index + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[index + 1])) {
      const headers = splitTableRow(line);
      index += 2;
      const rows = [];
      while (index < lines.length && /^\s*\|/.test(lines[index])) {
        rows.push(splitTableRow(lines[index]));
        index += 1;
      }
      const headHtml = headers.map((cell) => `<th>${renderInline(cell)}</th>`).join('');
      const bodyHtml = rows
        .map(
          (row) =>
            `<tr>${headers
              .map((_, cellIndex) => `<td>${renderInline(row[cellIndex] || '')}</td>`)
              .join('')}</tr>`
        )
        .join('');
      html.push(`<table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`);
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quoteLines = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^\s*>\s?/, ''));
        index += 1;
      }
      html.push(`<blockquote>${renderReadmeHtml(quoteLines.join('\n'))}</blockquote>`);
      continue;
    }

    if (/^\s*-\s+/.test(line)) {
      const items = [];
      while (index < lines.length && /^\s*-\s+/.test(lines[index])) {
        items.push(`<li>${renderInline(lines[index].replace(/^\s*-\s+/, ''))}</li>`);
        index += 1;
      }
      html.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items = [];
      while (index < lines.length) {
        if (/^\d+\.\s+/.test(lines[index])) {
          let item = lines[index].replace(/^\d+\.\s+/, '');
          index += 1;
          // Attach indented continuation lines (e.g. nested code blocks).
          const extra = [];
          while (index < lines.length && /^\s{2,}\S/.test(lines[index])) {
            extra.push(lines[index].replace(/^\s+/, ''));
            index += 1;
          }
          if (extra.length) {
            item = `${renderInline(item)}\n${renderReadmeHtml(extra.join('\n'))}`;
          } else {
            item = renderInline(item);
          }
          items.push(`<li>${item}</li>`);
          continue;
        }
        if (!lines[index].trim()) {
          index += 1;
          continue;
        }
        break;
      }
      html.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    const paragraph = [line.trim()];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^```/.test(lines[index]) &&
      !/^#{1,6}\s+/.test(lines[index]) &&
      !/^\s*\|/.test(lines[index]) &&
      !/^\s*>\s?/.test(lines[index]) &&
      !/^\s*-\s+/.test(lines[index])
    ) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    html.push(`<p>${renderInline(paragraph.join(' '))}</p>`);
  }

  return html.join('\n');
}

/** Order matters: each script adds to or consumes the CubeTimer namespace. */
export const SCRIPT_FILES = Object.freeze([
  'js/time-format.js',
  'js/score-stats.js',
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

  const [template, styles, readme, ...scripts] = await Promise.all([
    readSrc('index.html'),
    readSrc('styles.css'),
    readFile(path.join(rootDir, 'README.md'), 'utf8'),
    ...SCRIPT_FILES.map(readSrc),
  ]);

  if (!template.includes(STYLE_MARKER)) {
    throw new Error(`src/index.html is missing the style marker: ${STYLE_MARKER}`);
  }
  if (!template.includes(SCRIPT_MARKER)) {
    throw new Error(`src/index.html is missing the script marker: ${SCRIPT_MARKER}`);
  }
  if (!template.includes(README_MARKER)) {
    throw new Error(`src/index.html is missing the README marker: ${README_MARKER}`);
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
    .replace(README_MARKER, () => renderReadmeHtml(readme))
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
