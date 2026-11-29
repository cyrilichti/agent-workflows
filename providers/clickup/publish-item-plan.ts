export function formatPlanComment(marker: string, content: string): string {
  const longest = Math.max(2, ...[...content.matchAll(/`+/g)].map(match => match[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${marker}${fence}markdown\n${content}\n${fence}`;
}
