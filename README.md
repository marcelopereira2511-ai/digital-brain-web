# Digital Brain (web)

A personal knowledge base as a web app: projects, each with a summary history,
a message log and pending actions. Built to replace a notes vault with a
structured, queryable database — and to let AI assistants read and write to it
safely over an MCP endpoint.

> Portfolio copy of a personal project. Bring your own Supabase project to run it.

## Features

- **Projects** with active / paused / closed / archived states, pagination and
  a Markdown summary editor with live preview.
- **Summary history** — every summary kept in a log; the latest is cached on
  the project.
- **Messages** and **pending actions** per project, with status transitions and
  a one-open-action invariant enforced in the database.
- **MCP server** (`app/api/mcp`) — token-authenticated RPC endpoints so an AI
  assistant can list/read/update projects, messages and actions. Tokens are
  stored only as SHA-256 hashes; all access goes through RLS-aware RPCs.
- **Obsidian backup** — a one-way, read-only export script that writes one
  Markdown file per project to a local vault folder.

## Tech stack

- **Framework:** Next.js (App Router), React, TypeScript, Zod.
- **Backend:** Supabase (Postgres, Auth, RLS) via `@supabase/ssr`.
- **Types:** generated from the live Supabase schema (`npm run db:types`).

## Getting started

```bash
npm install
cp .env.example .env.local    # your own Supabase values (see comments in the file)
npm run dev                   # http://localhost:3000
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm run typecheck` | TypeScript check |
| `npm run test` | Tests |

## Notes

Cleaned, standalone copy for public viewing — internal verification notes and
assistant-config files were removed; no secrets or environment files included.
