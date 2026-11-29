import type { ParentItem } from '../../commands/create-child-item.ts';
import type { Destination } from '../../commands/save-item.ts';

export function childItemDestination(parent: ParentItem): Destination {
  const team = parent.destination.team?.id;
  const project = parent.destination.project?.id;
  if (!team?.trim() || (parent.destination.project && !project?.trim())) {
    throw new Error('Official parent team and project are required.');
  }
  return { team, ...(project ? { project } : {}) };
}
