export type Run = (program: string, args: string[], input?: string) => string;
export type RecordValue = Record<string, unknown>;
export type Candidate = {
  label: string;
  value: string | { team: string; project?: string };
  match: 'native_url' | 'exact_id' | 'normalized_exact_name' | 'whole_word_name' | 'possible';
  name: string;
};

export function json(run: Run, program: string, args: string[], input?: string): unknown {
  const output = run(program, args, input);
  const start = output.search(/^[\[{]/m);
  if (start < 0) throw new Error(`${program} returned no JSON result.`);
  return JSON.parse(output.slice(start));
}

export function records(value: unknown): RecordValue[] {
  if (Array.isArray(value)) return value.filter(entry => entry && typeof entry === 'object');
  if (!value || typeof value !== 'object') return [];
  const object = value as RecordValue;
  if (typeof object.id === 'string') return [object];
  if (Array.isArray(object.nodes)) return records(object.nodes);
  for (const key of ['data', 'teams', 'projects', 'spaces', 'folders', 'lists']) {
    if (object[key] !== undefined) {
      const nested = records(object[key]);
      if (nested.length || Array.isArray(object[key])) return nested;
    }
  }
  return [];
}

export function field(value: RecordValue, key: string): string {
  return typeof value[key] === 'string' ? value[key] as string : '';
}

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[\s._/-]+/g, ' ').trim();
}

export function normalizeDestinationName(value: string): string {
  return normalize(value.replace(/\p{Dash_Punctuation}/gu, '-'));
}

export function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_value, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let prior = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1,
        prior + Number(a[i - 1] !== b[j - 1]));
      prior = old;
    }
  }
  return row[b.length]!;
}

export function destinationNameMatcher(query: string) {
  // Keep language suffixes such as C++ and C# attached to the name.
  const wordBoundary = '[^\\p{L}\\p{M}\\p{N}+#]';
  const words = query.split(' ');
  const phrase = words.every(word => /^[\p{L}\p{M}\p{N}]+$/u.test(word))
    ? words.map(word => RegExp.escape(word)).join(wordBoundary + '+')
    : RegExp.escape(query);
  const wholeWordName = query
    ? new RegExp('(?:^|' + wordBoundary + ')' + phrase + '(?:$|' + wordBoundary + ')', 'u')
    : undefined;
  return (name: string): Candidate['match'] | undefined => {
    const normalized = normalizeDestinationName(name);
    if (!query || !normalized) return undefined;
    if (wholeWordName?.test(normalized)) return 'whole_word_name';
    if (normalized.includes(query) || query.includes(normalized) ||
      (query.length > 5 && distance(query, normalized) <= 2)) return 'possible';
    return undefined;
  };
}

export type MatchName = ReturnType<typeof destinationNameMatcher>;

export function classify(reference: string, id: string, names: [name: string, alias: string],
  matchName: MatchName, url = '',
  kind?: 'team' | 'project'):
  Candidate['match'] | undefined {
  if (reference.includes('://')) {
    const parsed = new URL(reference);
    if (parsed.hostname !== 'linear.app') return undefined;
    if (url && reference.replace(/\/$/, '') === url.replace(/\/$/, '')) {
      return 'native_url';
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    const type = parts.findIndex(part => part === kind);
    const token = type >= 0 ? parts[type + 1] : undefined;
    if (token && (token === id || names.some(name => normalize(name) === normalize(token)))) {
      return 'native_url';
    }
    return undefined;
  }
  if (reference === id) return 'exact_id';
  const query = normalize(reference);
  if (query && names.some(name => normalize(name) === query)) return 'normalized_exact_name';
  return matchName(names[0]);
}
