# Change Design

- Before editing an artifact, inspect its purpose, relevant conventions,
  similar artifacts, and affected dependencies. Reuse an existing shared
  mechanism when it meets the requirement.
- Define each behavior in the artifact that governs it. Refer to that
  definition from other artifacts and keep the details needed to use each
  artifact in context.
- Validate the change where the result can guide an implementation decision
  or verify an outcome that would otherwise be uncertain.
- When a contract changes, update its affected producers, consumers, tests,
  and documentation as part of the same change.
- When removing or replacing behavior, trace its dependencies and remove
  implementation, tests, and active guidance that serve only the retired
  behavior. Preserve what supported behavior, compatibility, or migration
  still requires.
