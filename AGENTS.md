# Guide for AI coding agents

This file is for every AI coding agent working in this repository: Claude, Gemini,
Jules, Codex, Copilot, Cursor and others. It is the single source of truth.
`CLAUDE.md` and `GEMINI.md` only point here, so change the rules in this file.

## What this is

**angryshallot** (formerly Mise / culinary-ops) is the back-of-house operations app
for a multi-venue hospitality group. It covers recipes with live costing,
ingredients and allergens, invoice review, events, banquets (BEOs), custom menus,
festivals, production, preservation, smoking and a monthly operating tracker.

The owner, Jeff, is a working chef, not a developer. Talk to him in kitchen terms,
not code terms. He makes the business decisions. Anything marked **❓ Jeff** in
the roadmap is his call: don't build past it without his answer.

The whole app lives in `culinary-ops/`. Run every command from there.

## Read before you change anything

1. `culinary-ops/AGENTS.md`: this version of Next.js is newer than your
   training data. Read `culinary-ops/node_modules/next/dist/docs/` before writing
   Next.js code.
2. `culinary-ops/README.md`: features, roles and quick start.
3. `culinary-ops/ROADMAP.md`: the **only** list of planned work, and the
   **Standing decisions** Jeff has made. Before starting an item, check its claims
   against the current code.
4. `culinary-ops/docs/repository-structure.md`: where code lives and how to test.
5. The `culinary-ops/docs/` page for the feature you are touching.

## Stack

Next.js 16 (App Router), React 19, TypeScript, Prisma 6 on PostgreSQL,
next-auth v5, Tailwind 4, zod. Node 22.13+. Hosted on DigitalOcean App Platform
(`culinary-ops/.do/app.yaml`), which deploys from `main`.

Domain code lives in `culinary-ops/lib/<domain>/`, with tests next to the code it
checks. Pages are in `culinary-ops/app/(app)/`, API routes in
`culinary-ops/app/api/`, and shared UI in `culinary-ops/components/`.

## Hard rules

1. **Production data is off limits.** Never connect to, migrate, seed or reset
   the production database. Use only the local or disposable test databases the
   repo's scripts create (`./scripts/dev-setup.sh` and the `test:*` scripts). If
   you are given or find a real connection string, stop and tell Jeff. Never
   print, log or commit secrets or `.env` files.
2. **Schema changes are migrations.** Each change is a new folder in
   `culinary-ops/prisma/migrations/`. Never use `prisma db push`,
   `migrate reset` or edit an applied migration. Keep existing data: retired
   features keep their tables (see README and ROADMAP).
3. **Git:** work on a new branch. Never commit or push to `main`, never
   force-push, never rewrite someone else's history. `main` deploys to the live
   site.
4. **Delete nothing live.** Don't remove data, tables or saved records. Never
   bulk-merge or clear data on the strength of the roadmap alone.
5. **The numbers must be exact.** Recipe cost, food-cost %, unit conversions,
   yields, allergens, diet marks and invoice prices drive real purchasing and guest
   safety. Any change to that logic needs a unit test next to it in `lib/`. Never
   claim allergen-free, vegan or vegetarian without data: unknown prints
   "not recorded".
6. **Respect roles.** Staff can view, Manager can edit, Admin can do everything.
   New pages, server actions and API routes must check the role on the server the
   way existing code does (`requireUser`, `requireRole`, `requireActiveUser` in
   `culinary-ops/lib/auth/session.ts`). Hiding a button is not access control.
7. **No new outside services.** Don't add paid AI, external APIs, analytics or new
   npm dependencies without asking. Invoice and thermometer OCR is local
   (Tesseract) on purpose.
8. **Keep the brand and print rules.** Colors, type and the print rules (kitchen
   sheets in black and white, client documents in color) are in the Standing
   decisions and `culinary-ops/docs/stylesheet-architecture.md`.
9. **When unsure, ask.** If a kitchen term, workflow or decision isn't clear,
   ask Jeff instead of guessing. Say when you are not certain.

## Checks

The same checks CI runs (`.github/workflows/ci.yml`). Run them from
`culinary-ops/` before you call anything done:

```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```

For database or screen changes, also run the matching integration and browser
suites against a throwaway database (they need the PostgreSQL server binaries).
See `culinary-ops/docs/repository-structure.md`, for example:

```bash
PREP_BROWSER_SMOKE=1 BROWSER_SUITES="workspace" npm run test:transactions
```

Never skip, disable or weaken a test to get a pass. If a check fails or you could
not run it, say so and show the error.

## Finishing a task

- Update the docs: the feature's `docs/` page, the README features table if
  behavior changed, and the item's status in `ROADMAP.md` (with the commit).
- Write commit messages in plain language that say what changed for the kitchen.
- Report to Jeff in plain language:
  - what changed, as he will see it on screen or on paper
  - which files changed
  - which checks passed, which failed, and what you could not verify
  - anything he should try by hand
  - any decision you need from him
