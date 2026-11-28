# Contributing

## Workflow

1. Create a branch from `main`: `feat/daily-task`, `fix/lesson-lock`, `docs/deploy`.
2. Make focused commits using [Conventional Commits](https://www.conventionalcommits.org/):
   `feat(api): add daily task endpoint`, `fix(webapp): keep video position on resume`.
3. Run `make lint test` before pushing.
4. Open a pull request; CI must be green before merging.

## Conventions

- **Business rules go in `backend/app/services/`**, not in routes or bot handlers.
- **Every access check happens on the server.** The Mini App never decides what a user may see.
- **Schema changes need an Alembic migration.** CI fails if models and migrations drift (`alembic check`).
- **User-facing text** lives in `webapp/src/i18n/{uz,en}.json` and `backend/app/bot/texts.py`. Add both languages.
- **New API fields** must be mirrored in `webapp/src/api/types.ts`.
