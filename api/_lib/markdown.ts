import type { Faida } from './faida.js';

export function escapeYamlString(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');

  return `"${escaped}"`;
}

export function serializeFaidaToMarkdown(faida: Faida): string {
  const frontmatter: string[] = [
    '---',
    `id: ${escapeYamlString(faida.id)}`,
    `title: ${escapeYamlString(faida.title)}`,
    `category: ${escapeYamlString(faida.category)}`,
  ];

  if (faida.book?.trim()) {
    frontmatter.push(`book: ${escapeYamlString(faida.book.trim())}`);
  }

  if (faida.author?.trim()) {
    frontmatter.push(`author: ${escapeYamlString(faida.author.trim())}`);
  }

  if (faida.sourceRef?.trim()) {
    frontmatter.push(`sourceRef: ${escapeYamlString(faida.sourceRef.trim())}`);
  }

  if (faida.tags.length > 0) {
    frontmatter.push('tags:');
    for (const tag of faida.tags) {
      frontmatter.push(`  - ${escapeYamlString(tag)}`);
    }
  } else {
    frontmatter.push('tags: []');
  }

  frontmatter.push(`favorite: ${faida.favorite ? 'true' : 'false'}`);
  frontmatter.push(`createdAt: ${escapeYamlString(faida.createdAt)}`);
  frontmatter.push(`updatedAt: ${escapeYamlString(faida.updatedAt)}`);
  frontmatter.push('---');

  const sections: string[] = [frontmatter.join('\n'), faida.content.trim()];

  const comment = faida.comment?.trim();
  if (comment) {
    sections.push(`<!-- comment -->\n${comment}`);
  }

  return `${sections.join('\n\n')}\n`;
}
