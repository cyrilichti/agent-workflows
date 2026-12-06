import { extractPlanComment as linear } from '../providers/linear/read-item-plan.ts';
import { extractPlanComment as clickup } from '../providers/clickup/read-item-plan.ts';
import type { ItemComment, ItemProvider } from './read-item.ts';

export const approvedPlanMarker = 'Agent-Workflows-Approved-Plan:\n\n';

const adapters = { linear, clickup };

export function readItemPlan(provider: ItemProvider, comments: ItemComment[]): string {
  return adapters[provider](comments, approvedPlanMarker);
}
