import type { Input } from '../commands/save-item.ts';

export function parseMutationJson(output: string): unknown {
  const start = output.search(/^[\[{]/m);
  if (start < 0) throw new Error('Item mutation returned no JSON result.');
  return JSON.parse(output.slice(start));
}

export function normalizeSavedItem(output: unknown, input: Input) {
  if (Array.isArray(output) && output.length !== 1) {
    throw new Error('Item mutation did not return exactly one item.');
  }
  const record = Array.isArray(output) ? output[0] : output;
  if (!record || typeof record !== 'object') {
    throw new Error('Item mutation returned no item.');
  }
  const value = record as Record<string, unknown>;
  const id = value.id ?? value.identifier ?? input.item_id;
  if (typeof id !== 'string' || !id.trim()) {
    throw new Error('Item mutation returned no item ID.');
  }
  return {
    status: 'saved' as const,
    item_id: id,
    item_reference: typeof value.identifier === 'string' ? value.identifier : id,
    title: typeof value.title === 'string' ? value.title :
      typeof value.name === 'string' ? value.name : input.title,
    url: typeof value.url === 'string' ? value.url : undefined,
    provider_status: typeof value.status === 'string' ? value.status :
      value.status && typeof value.status === 'object' &&
      typeof (value.status as Record<string, unknown>).status === 'string'
        ? (value.status as Record<string, unknown>).status :
        value.state && typeof value.state === 'object' &&
        typeof (value.state as Record<string, unknown>).name === 'string'
          ? (value.state as Record<string, unknown>).name : undefined,
  };
}
