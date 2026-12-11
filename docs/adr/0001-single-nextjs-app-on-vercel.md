# ADR 0001: One Next.js app on Vercel, no separate backend

This records why Naego is built as a single Next.js application deployed on Vercel, with no separate backend service and nothing containerized in production.

**Last updated:** 2026-12-11

## Status

Accepted.

## Context

Naego needs: server-rendered pages, a JSON API, server-side form handling, and one daily scheduled job. It is built and run by a small team (potentially one person), and it must run on free tiers (Vercel Hobby, Neon Free).

## Decision

Build one Next.js (App Router) application. Pages, the REST API (route handlers under `app/api/v1`), server actions, and the cron job all live in this one codebase and deploy as Vercel Functions. There is no separate Express/Fastify backend, and nothing runs in Docker in production.

## Consequences

- One deploy, one set of environment variables, one place to look for any piece of logic.
- API handlers and server actions can share code directly (Zod schemas, `lib/` helpers) with no network hop or duplicated client.
- The team gives up the option to scale or deploy the API independently of the frontend; for this project's scale (a handful of users, a few thousand ledger rows), that's not a real cost.
- Vercel Functions are stateless and have execution time limits; this is fine, since nothing in Naego's design needs a long-running process (the one background need, a daily cleanup, fits Vercel Cron on the Hobby plan).
