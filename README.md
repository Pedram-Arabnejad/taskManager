# TaskFlow API

Multi-user task manager REST API built with **Express 5**, **PostgreSQL** and **Clean Architecture**
— JWT access tokens, opaque rotating refresh tokens with reuse detection, and role-based access
control, with layer boundaries enforced by ESLint.

[![CI](https://github.com/Pedram-Arabnejad/taskManager/actions/workflows/ci.yml/badge.svg)](https://github.com/Pedram-Arabnejad/taskManager/actions/workflows/ci.yml)
[![OpenAPI](https://img.shields.io/badge/OpenAPI-3.0-success)](src/presentation/http/openapi/openapi.yaml)

## Features

- Email/password registration and login; passwords hashed with **argon2id** (OWASP baseline).
- **Refresh token rotation** with reuse detection: replaying a used token revokes every session.
- Owner-scoped projects and tasks. Another user's resource answers **404**, never 403, so its
  existence does not leak.
- Task workflow (`TODO → IN_PROGRESS → DONE`), priority, due dates and `completedAt` bookkeeping.
- Pagination, filtering, search and sorting on every collection (`page`, `limit`, `q`, `status`,
  `priority`, `dueBefore`, `sort`, `order`).
- Admin area: list users, change a role. An admin cannot change their own role.
- Hardening: helmet, CORS from environment, 10 req/min on auth, 100 req/min on the API,
  100 kb body limit, and one documented error envelope for every failure.
- Liveness and readiness probes (`/health`, `/health/ready`).
- Swagger UI at `/docs`, generated from the committed `openapi.yaml`.
- 215 tests: domain and use cases against in-memory fakes, HTTP suites through supertest, the
  argon2 and JWT adapters, the Prisma repositories against a real Postgres, and a full
  HTTP-to-PostgreSQL flow (register, rotation and reuse, ownership, RBAC, cascade).

## Architecture

```mermaid
flowchart TB
  subgraph Presentation
    R[Routes] --> C[Controllers]
    C --> S[Zod schemas]
    C --> V[Middlewares: auth, validate, rate limit]
  end
  subgraph Application
    U[Use cases]
    D[DTOs]
  end
  subgraph Domain
    E[Entities + value objects]
    P[Repository and service ports]
    X[Domain errors]
  end
  subgraph Infrastructure
    PR[Prisma repositories + mappers]
    JW[JWT + argon2]
    DB[(PostgreSQL)]
  end
  Presentation --> Application
  Application --> Domain
  Infrastructure -.implements.-> Domain
  PR --> DB
```

The dependency rule points inwards: `domain` imports nothing but itself; `application` imports
`domain` only; `infrastructure` implements the ports; `presentation` may call `application` but
never Prisma. `src/container.ts` is the composition root and the only file allowed to know all
concrete classes. `eslint.config.mjs` turns those rules into build failures.

## Tech stack

| Concern    | Choice                                               | Why                                                  |
| ---------- | ---------------------------------------------------- | ---------------------------------------------------- |
| Runtime    | Node.js 22 LTS                                       | Current LTS, native `fetch`, `crypto.randomUUID`     |
| Language   | TypeScript 5.9, `strict`, `noUncheckedIndexedAccess` | Fewer runtime surprises at the boundary              |
| HTTP       | Express 5                                            | Async errors propagate; the spec's target framework  |
| Database   | PostgreSQL 16 + Prisma 6                             | Typed queries, committed SQL migrations              |
| Validation | Zod (strict objects)                                 | One schema per endpoint; unknown fields are rejected |
| Auth       | `jsonwebtoken` + `argon2`                            | HS256 access tokens, argon2id password hashes        |
| Logging    | pino / pino-http                                     | Structured JSON logs, request ids included           |
| Docs       | OpenAPI 3 + swagger-ui-express                       | The spec and the UI cannot drift apart               |
| Tests      | Jest + ts-jest + supertest                           | Unit speed plus real HTTP assertions                 |
| Tooling    | pnpm, ESLint flat config, Prettier                   | Reproducible installs; layer rules in CI             |

## Design patterns used

| Pattern                                        | Where                                                                         | Why                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------- |
| Clean Architecture / dependency rule           | `src/domain`, `src/application`, `src/infrastructure`, `src/presentation`     | Business rules stay independent of Express and Prisma |
| Repository                                     | `domain/repositories/*.ts` + `infrastructure/repositories/prisma-*.ts`        | Swap persistence for in-memory fakes in tests         |
| Ports & adapters                               | `domain/services/password-hasher.ts`, `token-service.ts`, `health-probe.ts`   | Security and DB details are implementation choices    |
| Manual dependency injection (composition root) | `src/container.ts`                                                            | No framework magic; every dependency is visible       |
| Factory                                        | `createApp`, `createContainer`, `buildAuthSlice`, entity `create`/`rehydrate` | Tests build the same graph with different adapters    |
| Mapper                                         | `infrastructure/repositories/mappers/*.ts`                                    | Prisma rows never leak into the domain                |
| Presenter                                      | `presentation/http/presenters/*.ts`                                           | `passwordHash` is not part of any response type       |
| Value object                                   | `domain/value-objects/email.ts`                                               | Normalisation and validation in one place             |
| Static factory / domain guard                  | `Task.create`, `Task.changeStatus`                                            | Invalid states are unrepresentable                    |

## Quick start

Requires Node 22+, pnpm and Docker.

```bash
git clone <repo-url> taskflow-express-api
cd taskflow-express-api
cp .env.example .env
docker compose up --build          # starts Postgres, runs migrations, starts the API
```

- API: <http://localhost:3000>
- Swagger UI: <http://localhost:3000/docs>
- Liveness: <http://localhost:3000/health>
- Readiness (checks Postgres): <http://localhost:3000/health/ready>

Optional demo data:

```bash
docker compose exec app pnpm prisma:seed   # needs SEED_ADMIN_PASSWORD and SEED_DEMO_PASSWORD
```

Without Docker, run Postgres yourself, point `DATABASE_URL` at it, then:

```bash
pnpm install
pnpm prisma generate
pnpm prisma:deploy
pnpm dev
```

## API overview

Base path `/api/v1`. Full schemas: [`openapi.yaml`](src/presentation/http/openapi/openapi.yaml) or `/docs`.

| Method           | Path                         | Auth  | Purpose                                    |
| ---------------- | ---------------------------- | ----- | ------------------------------------------ |
| GET              | `/health`, `/health/ready`   | —     | Liveness and readiness                     |
| POST             | `/auth/register`             | —     | Create an account (409 on duplicate email) |
| POST             | `/auth/login`                | —     | Token pair + user                          |
| POST             | `/auth/refresh`              | —     | Rotate the refresh token                   |
| POST             | `/auth/logout`               | —     | Revoke a refresh token (idempotent, 204)   |
| GET              | `/auth/me`                   | user  | Current user                               |
| GET/POST         | `/projects`                  | user  | List (paged, search) or create             |
| GET/PATCH/DELETE | `/projects/:projectId`       | owner | Read, update, delete (404 if not owner)    |
| GET/POST         | `/projects/:projectId/tasks` | owner | List (filter/sort) or create               |
| GET/PATCH/DELETE | `/tasks/:taskId`             | owner | Read, update, delete                       |
| PATCH            | `/tasks/:taskId/status`      | owner | Move through the workflow (422 if illegal) |
| GET              | `/admin/users`               | admin | List users (paged, search)                 |
| PATCH            | `/admin/users/:userId/role`  | admin | Change a role (422 for own role)           |

Errors always look like:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "field": "email", "message": "Invalid email" }],
    "requestId": "..."
  }
}
```

## Auth model

- **Access token** — JWT HS256, 15 minutes, claims `sub`, `role`, `iat`, `exp`, `iss: taskflow`.
  Sent as `Authorization: Bearer <token>`. Never stored server-side.
- **Refresh token** — 48 random bytes, base64url. Only its SHA-256 hash is stored, so a database
  leak cannot be replayed.
- **Rotation** — every refresh revokes the presented token and issues a new pair
  (`revokedAt`, `replacedById`). Presenting an already revoked token is reuse: all of that user's
  tokens are revoked and the request fails with `401 REFRESH_TOKEN_REUSED`. The revoke is an atomic
  compare-and-set, so two concurrent refreshes with the same token cannot both succeed.
- **Roles** — `USER` (default) and `ADMIN`. `authenticate` proves identity (401), `authorize` checks
  the role (403). Ownership is checked in the use cases and answers 404.

## Running tests

```bash
pnpm test              # unit: domain + use cases with fakes

# Everything below needs Postgres (the compose db service needs JWT_ACCESS_SECRET from .env)
docker compose up -d db                     # Postgres, also creates taskflow_test
$env:DATABASE_URL="postgresql://app:app@localhost:5432/taskflow_test"   # PowerShell; use export on bash
pnpm prisma:deploy     # apply migrations to the test database
pnpm test:db           # Prisma repositories against real Postgres
pnpm test:integration  # HTTP suites: in-memory adapters, plus postgres-flow against real Postgres
pnpm test:cov          # everything above + coverage thresholds
```

Coverage gates: 70% overall, 85% for `src/domain` and `src/application`, enforced per path.
CI runs the same sequence against a `postgres:16` service container.

## Project structure

```
prisma/                     schema, SQL migration, idempotent seed
src/server.ts               HTTP server + graceful shutdown (SIGTERM/SIGINT)
src/app.ts                  createApp(container): middleware order, routes, docs
src/container.ts            composition root (manual DI)
src/config/env.ts           Zod-validated environment, fails fast
src/domain/                 entities, value objects, repository/service ports, domain errors
src/application/use-cases/  auth, projects, tasks, admin
src/infrastructure/         Prisma repositories + mappers, JWT, argon2, pino
src/presentation/http/      routes, controllers, schemas, middlewares, presenters, openapi
tests/unit/                 domain + use-case tests
tests/integration/          supertest HTTP suites
tests/database/             Prisma repositories against a real Postgres
tests/fakes/                in-memory repositories and fake ports
docs/DECISIONS.md           every non-obvious choice, numbered
```

## Design decisions & known limitations

Full list with rationale in [`docs/DECISIONS.md`](docs/DECISIONS.md). The short version:

- **CommonJS, not ESM** — keeps ts-jest, Supertest and the Prisma CLI on supported paths.
- **TypeScript pinned to 5.9** — the type-aware ESLint and ts-jest combination is validated there.
- **404 for foreign resources** — deliberate: 403 would confirm that an id exists.
- **Rate limit windows are optional env vars** — `RATE_LIMIT_*`, defaulting to the spec values.
- **`/api/v1` is throttled, probes are not** — health polling must never turn into a restart loop.
- **413 `PAYLOAD_TOO_LARGE`** — an extension of the documented code list for oversized bodies.
- **Seed is guarded** — it refuses `NODE_ENV=production` and non-local database hosts, and both seed
  passwords must be set explicitly (12+ characters, no placeholders).
- **`TRUST_PROXY`** — number of reverse proxies in front of the API (default 0). Set it behind a
  proxy or load balancer so rate limiting keys on the real client address.

Known limitations, stated honestly:

- Most HTTP suites use in-memory adapters for speed; one suite (`postgres-flow.e2e-spec.ts`)
  runs the production container end to end against Postgres, but it does not repeat every endpoint.
- The rate limiter keeps its counters in memory, so limits are per instance. Use a shared store
  (for example Redis) before running more than one replica.
- No Redis or queue: this project does not need them, and adding them would be out of scope.
- Refresh tokens are stored hashed but not encrypted; rotation plus reuse detection is what keeps
  the window small.

## What I would do next

1. `docker compose` based e2e job that runs the phase-8 check (clean clone → `/health/ready`) on
   every pull request.
2. A shared rate-limit store (Redis) for multi-instance deployments.
3. Request-level traces: propagate `x-request-id` to logs and responses (already done) plus metrics.
4. Password change and account deletion endpoints, with session revocation on password change.
5. Optional: Redis-backed rate limiting for multi-instance deployments.

## License

MIT — see [LICENSE](LICENSE).
