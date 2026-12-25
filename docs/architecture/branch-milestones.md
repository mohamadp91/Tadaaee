# Delivery plan: five milestone branches

The whole backend is delivered in five branches. Each branch is one reviewable milestone, and
each ends at a human review gate: the next branch starts only after the previous one is approved
and merged. Inside a branch, work is split into small Conventional Commits that follow the
roadmap order of the Backend Engineering Standard, so a reviewer can read the branch one step at
a time.

| #   | Branch                       | What it delivers                                                                                                                                                                                                                                                             |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `infra/backend-foundation`   | Project setup and CI, configuration, logging, error handling and response envelope, i18n, HTTP foundation (request ID, security headers, CORS, limits), health endpoints, `/api/v1` composition                                                                              |
| 2   | `infra/data-platform`        | PostgreSQL and Drizzle connection layer, migration workflow, PGlite test setup, schema conventions, database error translation, transaction and cursor-pagination helpers, Redis cache with outage policy, file-storage port with a first adapter, readiness checks wired in |
| 3   | `feat/identity-and-access`   | Users, roles and permissions, admin sign-in with email and password, sessions (cookie JWTs, refresh rotation and reuse detection, revocation), CSRF, rate limiting, audit log                                                                                                |
| 4   | `feat/editorial-publishing`  | Authors and team, content model (stories and poems), categories and tags, media, editor and admin content API, publishing workflow, public read endpoints, site settings, search                                                                                             |
| 5   | `feat/community-and-release` | Comments, ratings, moderation, OpenAPI documentation, security review and hardening, performance review, operations documentation, release checklist                                                                                                                         |

## How the branches map to the standard and the strategy

| Branch | Standard roadmap (section 20)                            | Strategy phases              |
| ------ | -------------------------------------------------------- | ---------------------------- |
| 1      | Rows 1 to 8                                              | Foundation                   |
| 2      | Rows 9 and 10, plus the storage abstraction (section 13) | Data platform                |
| 3      | Rows 11 and 12                                           | Identity and access          |
| 4      | Row 13 onward: posts, media, search, settings            | Editorial and public content |
| 5      | Row 13 onward: reviews, plus release work                | Community and release        |

## Decisions the owner must make before each branch

The standard (section 22) forbids guessing these. Branch 1 used defaults. For branch 2 the owner
answered, and the answers are recorded below. Each one is a configuration value or a single
file, so changing it later is cheap.

| Branch | Decision                                                      | Used or decided                                                                                                                               |
| ------ | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1      | Supported Bun version                                         | 1.4.5 (`.bun-version`)                                                                                                                        |
| 1      | Supported locales and default locale                          | `fa` and `en`, default `fa`                                                                                                                   |
| 1      | API response envelope                                         | The standard's section 7.3 shape                                                                                                              |
| 1      | Exact frontend origins for CORS                               | None configured (no cross-origin access)                                                                                                      |
| 2      | PostgreSQL and Redis hosting and topology                     | Docker locally and a managed host in production, PostgreSQL 18 (newest stable), TLS. Redis installed locally and on a host in production, TLS |
| 2      | PostgreSQL schema layout and the database module location     | One schema. Tables in `*.model.ts` files in each feature's infrastructure folder. Module at `src/common/database`                             |
| 2      | File storage provider and upload strategy                     | Any S3-compatible service (Arvan Cloud is a candidate), plus a local-disk adapter. Upload strategy decided in branch 4                        |
| 3      | Authentication policy (password, one-time code, or both)      | Email and password only                                                                                                                       |
| 3      | Role and permission matrix for Admin, Writer, User, Guest     | Accepted as proposed (see decision 0003)                                                                                                      |
| 3      | Token lifetimes, session policy, cookie `SameSite` and domain | 15 min / 7 days, Lax, host-only                                                                                                               |
| 3      | Email provider for verification codes                         | Not needed                                                                                                                                    |
| 4      | Content model, Persian search approach, media policy          | Not assumed                                                                                                                                   |
| 5      | Moderation policy and spam controls, OpenAPI approach         | Not assumed                                                                                                                                   |

Also decided for branch 2: UUIDv7 primary keys, migrations as a separate deployment step, and no
Docker files in the repository for now.

## Rules every branch follows

- One branch, one pull request, one human approval. Nothing starts on the next branch early.
- Unit and integration tests exist only for third-party boundaries. First-party behavior is
  verified by end-to-end tests through the real application.
- Every branch passes `npm run ci` before handoff: format, lint, architecture check, type check,
  all tests, and build.
- The handoff report in the pull request lists files changed, decisions, tests run and their
  results, security notes, manual verification steps, and known limitations.
