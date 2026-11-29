import { extractPlanComment as linear } from '../providers/linear/read-item-plan.ts';
import { extractPlanComment as clickup } from '../providers/clickup/read-item-plan.ts';
import type { ItemComment, ItemProvider } from './read-item.ts';

const adapters = { linear, clickup };

export function readItemPlan(provider: ItemProvider, comments: ItemComment[]): string {
  const marker = 'Agent-Workflows-Approved-Plan:\n\n';
  return adapters[provider](comments, marker);
}
