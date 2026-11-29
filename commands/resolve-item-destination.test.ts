import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveItemDestination } from './resolve-item-destination.ts';

function resolveClickUpLists(reference: string, ...listNames: string[]) {
  return resolveItemDestination('clickup', reference, (_program, args) => {
    if (args[0] === 'space') return JSON.stringify([{ id: 'space-1', name: 'Product' }]);
    if (args[0] === 'folder' && args[1] === 'list') return JSON.stringify([]);
    if (args[0] === 'list') return JSON.stringify(listNames.map((name, index) => ({
      id: `list-${index + 1}`, name,
    })));
    throw new Error(`Unexpected command: ${args.join(' ')}`);
  });
}

function resolveLinearProjects(reference: string, ...projectNames: string[]) {
  return resolveItemDestination('linear', reference, (_program, args) => {
    if (args[0] === 'team') return JSON.stringify([]);
    if (args[0] === 'project') return JSON.stringify(projectNames.map((name, index) => ({
      id: `project-${index + 1}`, name,
    })));
    if (args[0] === 'api') return JSON.stringify({ data: { project: { teams: {
      nodes: [{ id: 'team-1', key: 'A' }],
      pageInfo: { hasNextPage: false, endCursor: null },
    } } } });
    throw new Error(`Unexpected command: ${args.join(' ')}`);
  });
}

test('Linear prefers the complete project name over a weak substring', () => {
  assert.deepEqual(resolveLinearProjects('Atlas', 'Demandes ATLAS', 'AtlasPro'), {
    status: 'resolved', provider: 'linear', destination: { team: 'team-1', project: 'project-1' },
  });
});

test('Linear prefers an exact project name over a whole-word match', () => {
  assert.deepEqual(resolveLinearProjects('Atlas', 'Support Atlas', 'ATLAS'), {
    status: 'resolved', provider: 'linear', destination: { team: 'team-1', project: 'project-2' },
  });
});

test('Linear asks the user to choose between equally strong whole-word matches', () => {
  const result = resolveLinearProjects('Atlas', 'Demandes ATLAS', 'Support Atlas', 'AtlasPro');
  assert.deepEqual(result, { status: 'ambiguous', provider: 'linear', candidates: [
    { label: 'A / Demandes ATLAS', value: { team: 'team-1', project: 'project-1' }, match: 'whole_word_name' },
    { label: 'A / Support Atlas', value: { team: 'team-1', project: 'project-2' }, match: 'whole_word_name' },
  ] });
});

test('Linear recognizes consecutive project words separated by punctuation', () => {
  for (const name of ['Support Atlas–North Europe', 'Support Atlas: North Europe']) {
    assert.deepEqual(resolveLinearProjects('Atlas North', name), {
      status: 'resolved', provider: 'linear', destination: { team: 'team-1', project: 'project-1' },
    });
  }
});

test('Linear asks for clarification when a project name only matches part of a word', () => {
  assert.deepEqual(resolveLinearProjects('Apollo', 'ApolloX', 'Unrelated'), {
    status: 'ambiguous', provider: 'linear', candidates: [
      { label: 'A / ApolloX', value: { team: 'team-1', project: 'project-1' }, match: 'possible' },
    ],
  });
});

test('Linear still resolves a unique close spelling among unrelated projects', () => {
  assert.deepEqual(resolveLinearProjects('Apollo', 'Apoloo', 'Unrelated'), {
    status: 'resolved', provider: 'linear', destination: { team: 'team-1', project: 'project-1' },
    match: 'strong_unique_approximate',
  });
});

test('Linear applies whole-word matching to team names', () => {
  const result = resolveItemDestination('linear', 'Atlas', (_program, args) => {
    if (args[0] === 'team') return JSON.stringify([
      { id: 'team-1', key: 'SA', name: 'Support Atlas' },
    ]);
    return JSON.stringify([]);
  });
  assert.deepEqual(result, { status: 'resolved', provider: 'linear', destination: { team: 'team-1' } });
});

test('Linear project shared by two teams remains a user choice', () => {
  const result = resolveItemDestination('linear', 'Roadmap', (_program, args) => {
    if (args[0] === 'team') return JSON.stringify([]);
    if (args[0] === 'project') return JSON.stringify([
      { id: 'project-1', name: 'Roadmap', status: { type: 'planned' } },
    ]);
    return JSON.stringify({ data: { project: { teams: { nodes: [
      { id: 'team-1', key: 'A' }, { id: 'team-2', key: 'B' },
    ], pageInfo: { hasNextPage: false, endCursor: null } } } } });
  });
  assert.equal(result.status, 'ambiguous');
  assert.equal(result.candidates?.length, 2);
});

test('Linear exact team key resolves without a second choice', () => {
  const result = resolveItemDestination('linear', 'ICY', (_program, args) => {
    if (args[0] === 'team') return JSON.stringify([
      { id: 'team-1', key: 'ICY', name: 'Icyscreen' },
    ]);
    return JSON.stringify([]);
  });
  assert.deepEqual(result, { status: 'resolved', provider: 'linear',
    destination: { team: 'team-1' } });
});

test('Linear native project URL resolves through its project and team', () => {
  const url = 'https://linear.app/acme/project/roadmap-123/overview';
  const result = resolveItemDestination('linear', url, (_program, args) => {
    if (args[0] === 'team') return JSON.stringify([]);
    if (args[0] === 'project') return JSON.stringify([{ id: 'project-1',
      name: 'Roadmap', url }]);
    return JSON.stringify({ data: { project: { teams: { nodes: [
      { id: 'team-1', key: 'A' },
    ], pageInfo: { hasNextPage: false, endCursor: null } } } } });
  });
  assert.deepEqual(result, { status: 'resolved', provider: 'linear',
    destination: { team: 'team-1', project: 'project-1' } });
});

test('ClickUp exact list ID resolves after complete enumeration', () => {
  const result = resolveItemDestination('clickup', 'list-1', (_program, args) => {
    if (args[0] === 'space') return JSON.stringify([{ id: 'space-1', name: 'Product' }]);
    if (args[0] === 'folder' && args[1] === 'list') return JSON.stringify([]);
    if (args[0] === 'list') return JSON.stringify([{ id: 'list-1', name: 'Ideas' }]);
    throw new Error(`Unexpected command: ${args.join(' ')}`);
  });
  assert.deepEqual(result, { status: 'resolved', provider: 'clickup',
    destination: 'list-1' });
});

test('ClickUp prefers a whole-word match over a partial substring', () => {
  assert.deepEqual(resolveClickUpLists('Atlas', 'Demandes ATLAS', 'AtlasPro'), {
    status: 'resolved', provider: 'clickup', destination: 'list-1',
  });
});

test('ClickUp asks the user to choose between equally strong whole-word matches', () => {
  const result = resolveClickUpLists('Atlas', 'Demandes ATLAS', 'Support Atlas', 'AtlasPro');
  assert.equal(result.status, 'ambiguous');
  assert.deepEqual(result.candidates?.map(candidate => candidate.value), ['list-1', 'list-2']);
});

test('ClickUp asks for clarification when only a partial substring matches', () => {
  const result = resolveClickUpLists('Atlas', 'AtlasPro');
  assert.equal(result.status, 'ambiguous');
  assert.equal(result.candidates?.[0]?.match, 'possible');
});

test('ClickUp does not treat a partial word as a small spelling difference', () => {
  for (const name of ['ApolloX', 'Demandes — ApolloX']) {
    const result = resolveClickUpLists('Apollo', name);
    assert.deepEqual(result, {
      status: 'ambiguous', provider: 'clickup',
      candidates: [{ label: `Product / ${name}`, value: 'list-1', match: 'possible' }],
    });
  }
});

test('ClickUp still resolves a uniquely close spelling without a partial substring', () => {
  assert.deepEqual(resolveClickUpLists('Apollo', 'Apoloo'), {
    status: 'resolved', provider: 'clickup', destination: 'list-1',
    match: 'strong_unique_approximate',
  });
});

test('ClickUp folder names cannot compete with an actual list name', () => {
  const result = resolveItemDestination('clickup', 'Atlas North', (_program, args) => {
    if (args[0] === 'space') return JSON.stringify([{ id: 'space-1', name: 'Product' }]);
    if (args[0] === 'folder' && args[1] === 'list') {
      return JSON.stringify([{ id: 'folder-1', name: 'Atlas—North' }]);
    }
    if (args[0] === 'folder' && args[1] === 'get') {
      return JSON.stringify({ id: 'folder-1', name: 'Atlas—North', lists: [
        { id: 'backlog', name: 'Backlog' },
      ] });
    }
    if (args[0] === 'list') return JSON.stringify([{ id: 'close', name: 'Atlas Norta' }]);
    throw new Error(`Unexpected command: ${args.join(' ')}`);
  });
  assert.deepEqual(result, {
    status: 'resolved', provider: 'clickup', destination: 'close', match: 'strong_unique_approximate',
  });
});

test('ClickUp recognizes a complete multi-word project name within punctuation', () => {
  assert.deepEqual(resolveClickUpLists('Café Atlas', 'Demandes (CAFE-ATLAS) Europe'), {
    status: 'resolved', provider: 'clickup', destination: 'list-1',
  });
});

test('ClickUp treats typographic dashes as separators in multi-word names', () => {
  const destination = { status: 'resolved', provider: 'clickup', destination: 'list-1' };
  assert.deepEqual(resolveClickUpLists('Atlas North', 'Support Atlas–North Europe'), destination);
  assert.deepEqual(resolveClickUpLists('Atlas–North', 'Support Atlas North Europe'), destination);
});

test('ClickUp recognizes consecutive project words separated by punctuation in the list name', () => {
  assert.deepEqual(resolveClickUpLists('Atlas North', 'Support Atlas: North Europe'), {
    status: 'resolved', provider: 'clickup', destination: 'list-1',
  });
});

test('ClickUp preserves symbols written as part of the project name', () => {
  const result = resolveClickUpLists('C++ Runtime', 'Notes C# Runtime Europe');
  assert.equal(result.status, 'not_found');
});

test('Linear and ClickUp treat language suffixes as part of the name', () => {
  for (const resolve of [resolveLinearProjects, resolveClickUpLists]) {
    for (const name of ['C++', 'C#']) {
      const result = resolve('C', name);
      assert.equal(result.status, 'ambiguous');
      assert.equal(result.candidates?.[0]?.match, 'possible');
      assert.equal(resolve(name, `Support ${name}`).status, 'resolved');
    }
  }
});

test('ClickUp prefers an exact list name over a whole-word match inside another list name', () => {
  assert.deepEqual(resolveClickUpLists('Atlas', 'Support Atlas', 'ATLAS'), {
    status: 'resolved', provider: 'clickup', destination: 'list-2',
  });
});

test('ClickUp resolves a List inside a Folder from Folder details', () => {
  const result = resolveItemDestination('clickup', 'Product / Delivery / Sprint',
    (_program, args) => {
      if (args[0] === 'space') return JSON.stringify([{ id: 'space-1', name: 'Product' }]);
      if (args[0] === 'folder' && args[1] === 'list') {
        return JSON.stringify([{ id: 'folder-1', name: 'Delivery' }]);
      }
      if (args[0] === 'folder' && args[1] === 'get') {
        return JSON.stringify({ id: 'folder-1', name: 'Delivery',
          lists: [{ id: 'list-1', name: 'Sprint' }] });
      }
      if (args[0] === 'list') return JSON.stringify([]);
      throw new Error(`Unexpected command: ${args.join(' ')}`);
    });
  assert.deepEqual(result, { status: 'resolved', provider: 'clickup',
    destination: 'list-1' });
});

test('ClickUp native List URL reads the exact List', () => {
  const result = resolveItemDestination('clickup',
    'https://app.clickup.com/123/v/li/list-1', (_program, args) => {
      assert.deepEqual(args, ['list', 'get', 'list-1', '--output', 'json']);
      return JSON.stringify({ id: 'list-1', name: 'Sprint' });
    });
  assert.deepEqual(result, { status: 'resolved', provider: 'clickup',
    destination: 'list-1' });
});

test('ClickUp rejects a foreign List URL before calling its CLI', () => {
  assert.throws(() => resolveItemDestination('clickup',
    'https://example.com/list/list-1', () => {
      throw new Error('CLI should not run.');
    }), /native ClickUp List URL/);
});

test('ClickUp preserves the exact-URL fallback for enumerated lists', () => {
  function resolveEnumeratedList(url: string) {
    return resolveItemDestination('clickup', url, (_program, args) => {
      if (args[0] === 'space') return JSON.stringify([{ id: 'space-1', name: 'Product' }]);
      if (args[0] === 'folder') return JSON.stringify([]);
      if (args[0] === 'list' && args[1] === 'list') {
        return JSON.stringify([{ id: 'list-1', name: 'Sprint', url: `${url}/` }]);
      }
      throw new Error(`Unexpected command: ${args.join(' ')}`);
    });
  }

  assert.deepEqual(resolveEnumeratedList('ftp://linear.app/sprint'), {
    status: 'resolved', provider: 'clickup', destination: 'list-1',
  });
  assert.deepEqual(resolveEnumeratedList('ftp://app.clickup.com/sprint'), {
    status: 'not_found', provider: 'clickup',
  });
});

test('ClickUp does not present a folder List as folderless', () => {
  const result = resolveItemDestination('clickup', 'Product / Sprint',
    (_program, args) => {
      if (args[0] === 'space') return JSON.stringify([{ id: 'space-1', name: 'Product' }]);
      if (args[0] === 'folder' && args[1] === 'list') {
        return JSON.stringify([{ id: 'folder-1', name: 'Delivery' }]);
      }
      if (args[0] === 'folder' && args[1] === 'get') {
        return JSON.stringify([{ id: 'folder-1', name: 'Delivery', lists: [
          { id: 'list-1', name: 'Sprint' },
        ] }]);
      }
      if (args[0] === 'list') return JSON.stringify([{ id: 'list-1',
        name: 'Sprint', folder: { id: 'folder-1', name: 'Delivery' } }]);
      throw new Error(`Unexpected command: ${args.join(' ')}`);
    });
  assert.equal(result.status, 'ambiguous');
  assert.equal(result.candidates?.length, 1);
  assert.equal(result.candidates?.[0]?.label, 'Product / Delivery / Sprint');
});
