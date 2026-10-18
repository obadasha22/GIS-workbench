# Push checks

`npm ci` / `npm install` installs the tracked hooks through the `prepare` script.
Existing custom hooks are preserved: installation stops and asks the maintainer to integrate them.
Run `node scripts/install-hooks.mjs` to install again without reinstalling dependencies.

Every branch push must end with a commit that updates `HANDOFF.md` and adds a new,
nonempty `docs/handoffs/<unique-id>.md` linked from it. Include the required sections
shown in `docs/HANDOFF_TEMPLATE.md`. Previous records are immutable. The hook also
refuses branch deletion, history rewrites, pushes to `main`/`master`, and uncommitted
changes. Tags do not change branch history and are outside this handoff check.

The GitHub workflow runs the same validator on branch pushes and pull requests.
It reports failures after receipt; it cannot reject a push on GitHub. Local hooks
can be bypassed and require installation in each clone. Repository rules requiring
the check would be a separate server configuration. AI instructions forbid bypassing
or weakening these safeguards.

References: [Git hooks](https://git-scm.com/docs/githooks),
[GitHub workflow events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).
