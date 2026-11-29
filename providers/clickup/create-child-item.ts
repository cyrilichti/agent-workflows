import type { ParentItem } from '../../commands/create-child-item.ts';
import type { Destination } from '../../commands/save-item.ts';

export function childItemDestination(parent: ParentItem): Destination {
  const list = parent.destination.list?.id;
  if (!list?.trim()) throw new Error('Official parent List is required.');
  return list;
}
