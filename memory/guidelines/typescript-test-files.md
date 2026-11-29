# TypeScript test files

Pair each TypeScript source file (`<name>.ts`) with a test file of the same
basename in the same directory (`<name>.test.ts`). Each test file must have a
corresponding TypeScript source file and directly test that file's behavior.

Keep test-only TypeScript code, including fixtures and helpers, inside
`*.test.ts` files. Every other TypeScript file must serve production code.

Create, move, rename, or remove both files together as the source changes.
Place tests that exercise collaborators through a source file's public behavior
in that source file's companion test file.

For example, [`commands/apply-item-label.ts`](../../commands/apply-item-label.ts)
is paired with [`commands/apply-item-label.test.ts`](../../commands/apply-item-label.test.ts).

Source: project convention stated by the user on 2026-11-29.
