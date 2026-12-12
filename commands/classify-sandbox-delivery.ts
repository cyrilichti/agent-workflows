const inspectionStates = new Set([
  'inspection published', 'inspection completed without findings', 'inspection incomplete',
  'inspection failed', 'inspection not attempted', 'unobserved',
]);
const labelStates = new Set(['agent-inspected applied', 'agent-inspected not applied', 'unobserved']);

function classifyInspection(text: string): 'success' | 'partial' | 'error' {
  const clean = text.replace(/\\[rnt]/g, ' ').replace(/[\\`*_]/g, '').replace(/\s+/g, ' ');
  const request = new Set(clean.match(/\binspection (?:completed without findings|not attempted|[a-z-]+)\b/g) ?? []);
  const item = new Set(clean.match(/\bagent-inspected (?:not applied|[a-z-]+)\b/g) ?? []);
  if (/\bRequest [^:]*:\s*unobserved\b/.test(clean)) request.add('unobserved');
  if (/\bItem [^:]*:\s*unobserved\b/.test(clean)) item.add('unobserved');
  const [inspection] = request;
  const [label] = item;
  if (request.size !== 1 || item.size !== 1 || !inspectionStates.has(inspection!) || !labelStates.has(label!)) {
    return 'error';
  }
  return (inspection === 'inspection published' || inspection === 'inspection completed without findings') &&
    label === 'agent-inspected applied' ? 'success' : 'partial';
}

export function classifySandboxDelivery(response: string, context: unknown) {
  let delivery = 'No valid delivery result was returned by the bridge.';
  let inspection: 'success' | 'partial' | 'error' = 'error';
  let teardown: {
    status: 'completed' | 'failed' | 'unobserved'; stage?: string; reason?: string; sandbox_context?: unknown;
  } = { status: 'unobserved', reason: 'No valid teardown result was returned.', sandbox_context: context };
  try {
    const bridge = JSON.parse(response);
    if (bridge.status !== 'completed') {
      if (typeof bridge.error?.message === 'string') delivery = bridge.error.message;
    } else {
      const result = JSON.parse(bridge.text);
      if (typeof result?.delivery === 'string' && result.delivery.trim()) {
        delivery = result.delivery;
        inspection = classifyInspection(delivery);
      }
      if (result?.teardown?.status === 'completed') {
        teardown = { status: 'completed' };
      } else if (result?.teardown?.status === 'failed' &&
        typeof result.teardown.stage === 'string' && typeof result.teardown.reason === 'string') {
        teardown = { status: 'failed', stage: result.teardown.stage,
          reason: result.teardown.reason, sandbox_context: context };
      }
    }
  } catch {
    // Invalid responses keep the original context available for diagnosis.
  }
  const diagnostic = teardown.reason ? ` (${teardown.stage ? `${teardown.stage}: ` : ''}${teardown.reason})` : '';
  return { inspection, teardown, notification: `${delivery}\n\nSandbox teardown: ${teardown.status}${diagnostic}` };
}

if (import.meta.main) {
  const [response = '', context = 'null'] = process.argv.slice(2);
  process.stdout.write(JSON.stringify(classifySandboxDelivery(response, JSON.parse(context))) + '\n');
}
