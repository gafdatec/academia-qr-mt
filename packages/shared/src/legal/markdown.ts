/**
 * Minimal Markdown → HTML for the legal templates only (headings, paragraphs, `**bold**`,
 * `- ` lists and pipe tables). Everything is HTML-escaped first, so values typed by the academy
 * can never inject markup. Not a general Markdown renderer.
 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function inline(text: string): string {
  return escapeHtml(text).replaceAll(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function table(lines: string[]): string {
  const [head = '', , ...rows] = lines;
  const th = cells(head)
    .map((c) => `<th>${inline(c)}</th>`)
    .join('');
  const body = rows
    .map(
      (r) =>
        `<tr>${cells(r)
          .map((c) => `<td>${inline(c)}</td>`)
          .join('')}</tr>`,
    )
    .join('');
  return `<table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`;
}

export function legalMarkdownToHtml(markdown: string): string {
  const out: string[] = [];
  for (const block of markdown.trim().split(/\n{2,}/)) {
    const lines = block.split('\n');
    const first = lines[0] ?? '';
    const heading = /^(#{1,3}) (.*)$/.exec(first);
    if (heading && lines.length === 1) {
      const level = (heading[1] ?? '#').length;
      out.push(`<h${level}>${inline(heading[2] ?? '')}</h${level}>`);
    } else if (lines.every((l) => l.trim().startsWith('|'))) {
      out.push(table(lines));
    } else if (lines.every((l) => l.startsWith('- '))) {
      out.push(`<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`);
    } else {
      out.push(`<p>${lines.map(inline).join('<br>')}</p>`);
    }
  }
  return out.join('\n');
}
