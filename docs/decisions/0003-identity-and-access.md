# Identity and access

- Sign-in is email and password (Argon2id). No one-time codes and no email provider.
- No public registration. The first admin is created with `npm run admin:create`.
- Roles: admin, writer, user. Guest means signed out. Permissions are defined in code.
- Access token: 15 minutes. Refresh token: rotates on every use; reuse revokes the session.
  A session ends 7 days after sign-in.
- Cookies are HttpOnly, SameSite=Lax and host-only. Frontend and API share one host.
- The sign-in limit is in memory: it assumes one process and resets on restart.
  Limit by IP at the reverse proxy.
