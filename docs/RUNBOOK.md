# Vyuh Operations Runbook

## Environment Variables (Production / Vercel)
- `DATABASE_URL` — PostgreSQL connection string (Supabase).
- `APP_ENCRYPTION_KEY` — 32-byte encryption key for AES-256-GCM credential & OAuth token encryption.
- `NEXT_PUBLIC_APP_URL` — Canonical public URL (e.g. `https://vyuh.vercel.app`).
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` — Google OAuth 2.0 credentials.
- `BING_CLIENT_ID`, `BING_CLIENT_SECRET` — Bing Webmaster OAuth 2.0 credentials.

## OAuth 2.1 Discovery Verification
- `GET /.well-known/oauth-authorization-server` — Returns RFC 8414 metadata.
- `GET /.well-known/oauth-protected-resource` and `GET /.well-known/oauth-protected-resource/mcp` — Returns RFC 9728 metadata.
- `POST /mcp` without `Authorization` returns HTTP `401` with `WWW-Authenticate: Bearer resource_metadata="..."`.

## Common Troubleshooting
- **Google/Bing connection shows `NEEDS_RECONNECT`:** Re-authorize that account in `/connect`. Failover automatically routes live queries to other healthy agency connections when available.
- **Prisma `P1001` / connection pool timeout:** Verify `DATABASE_URL` uses Supabase pooled port (`6543` with `?pgbouncer=true`) in serverless environments.
