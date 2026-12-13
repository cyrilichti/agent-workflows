import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { ItemProvider } from './read-item.ts';
import type { Destination } from './save-item.ts';
import { resolveItemProvider } from './resolve-item-provider.ts';
import * as linear from '../providers/linear/search-items.ts';
import * as clickup from '../providers/clickup/search-items.ts';

const adapters = { linear, clickup };

export type ItemMatch = {
  provider_id: string;
  title: string;
  status: string | null;
  destination: unknown;
};

export function searchItems(provider: ItemProvider, query: string): ItemMatch[] {
  return adapters[provider].searchItems(query);
}

export type ItemTitle = { item_id: string; title: string; url: string; closed: boolean };

export function listItemTitles(provider: ItemProvider, destination: Destination, label?: string): ItemTitle[] {
  if (provider === 'linear' && typeof destination === 'object' && destination?.team?.trim()) {
    return linear.listItemTitles(destination, label);
  }
  if (provider === 'clickup' && typeof destination === 'string' && destination.trim()) {
    return clickup.listItemTitles(destination, label);
  }
  throw new Error('Supply a resolved destination for the configured provider.');
}

if (import.meta.main) {
  try {
    const parent = dirname(import.meta.dirname);
    const root = basename(parent) === '.agents' ? dirname(parent) : parent;
    const provider = resolveItemProvider(join(root, 'agent-workflows.yaml'));
    if (provider !== 'linear' && provider !== 'clickup') {
      throw new Error('Configure item provider as linear or clickup.');
    }
    const { destination, label, open_only: openOnly } = JSON.parse(readFileSync(0, 'utf8')) as {
      destination: Destination;
      label?: string;
      open_only?: boolean;
    };
    const items = listItemTitles(provider, destination, label);
    process.stdout.write(`${JSON.stringify({ status: 'listed', items: openOnly ? items.filter(item => !item.closed) : items })}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ status: 'failed', stage: 'list_item_titles',
      reason: error instanceof Error ? error.message : String(error) })}\n`);
    process.exitCode = 1;
  }
}
