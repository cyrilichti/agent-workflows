import type { Input, Run } from '../../commands/apply-item-label.ts';

export function applyItemLabel(input: Input, run: Run) {
  try {
    const output = run('clickup-cli', ['task', 'add-tag', input.item_id,
      input.label, '--output', 'json']);
    const response = JSON.parse(output) as { success?: boolean; message?: string };
    if (response.success !== true && !/success|added/i.test(response.message ?? '')) {
      throw new Error('ClickUp did not confirm the tag addition.');
    }
    return { status: 'applied' as const, applied: true };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { status: 'failed' as const, applied: false,
      reason: /tag.*(?:not found|does not exist)|(?:missing|unknown) tag/i.test(detail)
        ? 'label_missing' as const : 'provider_failure' as const };
  }
}
