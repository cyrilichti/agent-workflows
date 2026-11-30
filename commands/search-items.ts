import type { ItemProvider } from './read-item.ts';
import { searchItems as linear } from '../providers/linear/search-items.ts';
import { searchItems as clickup } from '../providers/clickup/search-items.ts';

const adapters = { linear, clickup };

export type ItemMatch = {
  provider_id: string;
  title: string;
  status: string | null;
  destination: unknown;
};

export function searchItems(provider: ItemProvider, query: string, destinationId?: string): ItemMatch[] {
  return adapters[provider](query, destinationId);
}
