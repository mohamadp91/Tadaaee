# Operations

## Deploy

1. Back up the database.
2. `npm ci`, `npm run ci`, `npm run build`.
3. `npm run db:migrate` as a separate step, with the migration account.
4. `npm start` under a process manager, then check `/api/v1/health/ready`.

Run one process only: rate limits are held in memory.

## Session cleanup

Run `npm run db:cleanup` once a day, for example with cron (adjust the path):

```cron
15 3 * * * cd /srv/tadaee && npm run db:cleanup >> /var/log/tadaee-cleanup.log 2>&1
```

Cron has a minimal environment: make sure `npm` and `bun` are on its `PATH`,
and that the production variables are loaded.

## Reverse proxy

Terminate HTTPS, serve the frontend and `/api` from one host, set `X-Forwarded-For`,
and set `TRUST_PROXY=true`. Allow request bodies of at least 6 MB.
Keep the app listening on 127.0.0.1.

## Backups

Back up PostgreSQL daily with `pg_dump -Fc`, and the storage directory with it.
Test a restore with `pg_restore` into an empty database every month.

## Rollback

Redeploy the previous build. Migrations have no down scripts: restore the backup
if a migration must be undone.

## Incidents

Find the request by its `X-Request-Id` in the logs. To end every session:
`UPDATE sessions SET revoked_at = now() WHERE revoked_at IS NULL;`
Rotate `AUTH_JWT_SECRET` and `AUTH_CSRF_SECRET` if either may have leaked.

## Release checklist

- [ ] CI passes, including real PostgreSQL
- [ ] Production secrets and `CORS_ALLOWED_ORIGINS` are set
- [ ] A 3 MB image uploads through the proxy
- [ ] Sign-in, publish and public reading work in a browser
- [ ] A backup has been restored successfully

## Known limits

JPEG orientation is retained while other metadata is stripped; appended motion-photo data
is not removed. Comments and ratings rely on moderation and rate limits, with no CAPTCHA.
