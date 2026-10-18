# Git history exposure and cleanup strategy

Status: **analysis and plan only. Nothing in the history has been rewritten.** Rewriting needs the owner's approval.

## What is in the history today

- The repository has **no remote** (`git remote -v` is empty). Nothing has been pushed anywhere, so nothing has left this computer through Git.
- The old shared development password appears in **13 commits** (searched with `git log -S`). It was only ever a development password for the seeded test accounts. It is now refused by the password rules and is no longer in any current file.
- The old development database password appears in **3 commits** (compose file / example environment file). It protected a database on this computer only.
- The real `JWT_SECRET` and the real database password were **never committed** (they live in the untracked `.env`).
- The current working tree is clean: `npm run scan:secrets` finds nothing, and a pre-commit hook (`.githooks/pre-commit`, enabled with `npm run hooks:install`) blocks new secrets.

## Risk if the repository is pushed as it is

Anyone who could read the remote could read those old development values. They protect nothing real, but if the real accounts ever reused the old password it would matter. That is why real account rotation (see below) should happen before or together with the first push.

## Backup made first (non-destructive)

`backups/repo_before_phase2c_20261018.bundle` (all branches and tags, verified with `git bundle verify`). `backups/` is ignored by Git. Copy it to a second safe place (external disk). Restore with `git clone backups/repo_before_phase2c_20261018.bundle restored-repo`.

## Options

| Option | What it does | Consequences |
|---|---|---|
| A. Push as is, private repository only | Keeps full history | Old development values stay readable to anyone with access. Acceptable only if they are rotated and the repo stays private. |
| B. Fresh repository from the current clean state (recommended) | New repo, one starting commit (or a few), old history kept offline in the bundle | Loses commit-by-commit history online. Cleanest. No rewriting of the existing repo. |
| C. Rewrite with `git filter-repo` | Replaces the leaked strings in all 13 + 3 commits | Every commit hash changes; anyone with an older clone must re-clone; must be done on a copy, never on this repo first. |

Recommendation: **B** for the first remote push, keeping this repo and the bundle as the private archive. Choose C only if you want the full history online.

## Steps that need your approval (not done)

1. Choose A, B or C.
2. Rotate the real account passwords (script prepared, not run): see `scripts/rotate-credentials.ps1`.
3. Create the remote repository (private) yourself, or tell me which provider to prepare for.
