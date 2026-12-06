# Production deployment checklist

The selected target is Vercel with a separate production Supabase project and
Supabase's default Auth email delivery. This repository does not contain
production project identifiers or credentials, and no account settings were
changed. Edge/WAF and monitoring providers are deferred; the production
Supabase backup/PITR plan has not yet been confirmed.

## Vercel project setup

- Connect the repository to Vercel using the existing Next.js framework
  detection. Keep deployment credentials and production environment variables
  in Vercel's protected project settings, not GitHub Actions or source files.
- Set distinct environment variables for Preview and Production. Preview builds
  must use a non-production Supabase project and must never receive the
  production service-role key or production database URL.
- Configure `NEXT_PUBLIC_APP_URL` to the canonical production HTTPS origin and
  register the production and preview callback/redirect URLs in Supabase Auth.
  Vercel Production invitation and password-recovery links use
  `https://flockledgerupdated.vercel.app`; Preview and local links use their
  configured `NEXT_PUBLIC_APP_URL`.
- Review which branch Vercel treats as Production and protect that branch with
  the CI check before enabling automatic production deployments.
- The repository's GitHub Actions workflow validates code but does not deploy.
  Vercel's Git integration can build previews and production deployments once
  the project is connected and configured.

## Secrets and environments

### Smart daily record monitoring scheduler

The monitoring worker is exposed at `GET /api/cron/daily-record-monitoring` and
requires `Authorization: Bearer <CRON_SECRET>`. Configure a random secret of at
least 32 characters in the hosting provider's protected environment settings.
The route returns `503` if the secret is missing or too short and `401` for an
invalid token. Schedule the endpoint every five minutes using the hosting
provider's authenticated HTTP cron facility. The worker uses a bounded batch
size and deduplicates each recipient/stage in the database, so overlapping or
retried requests do not send duplicate reminders.

Vercel Cron Jobs can invoke this GET endpoint and pass `CRON_SECRET` as a bearer
token. A five-minute schedule requires Vercel Pro or Enterprise: Vercel Hobby
allows only one invocation per day and has up to 59 minutes of timing variance.
Verify the connected project's plan before configuring the interval. This
application repository does not currently contain a Vercel cron declaration.
The database migration, application deployment, secret configuration, and
scheduler activation are separate release steps; completing one does not
complete the others.

This repository does not contain verified Vercel project metadata or an
existing scheduler configuration. Before enabling the feature in a hosted
environment, verify the connected project and configure its scheduler through
that project's deployment settings. Do not treat this endpoint as scheduled
until a successful authenticated invocation and resulting database records
have been verified in a non-production environment.

- Keep separate Supabase projects and credentials for local development,
  staging, and production.
- Configure `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY`, and `NEXT_PUBLIC_APP_URL` in the hosting
  provider's encrypted environment settings. Add `DATABASE_URL` only to a
  trusted migration runner that needs direct database access.
- Never add real values to `.env.example`, source control, build logs, support
  tickets, or chat. The service-role key and database password must remain
  server-side.
- Rotate credentials that have appeared in tracked files, Git history, logs,
  or shared locations. Revoke old values after verifying the replacement.
- Set `NEXT_PUBLIC_APP_URL` to the canonical HTTPS origin. Configure the same
  origin and required redirect URLs in Supabase Auth.

## Auth, email, cookies, and headers

- Supabase's default Auth email delivery is only suitable for testing. With
  **Confirm email** on, the built-in sender delivers only to email addresses
  belonging to Supabase organization team members, and it allows only two
  emails per hour across the whole project. Other addresses fail sign-up with
  `email_address_not_authorized`; once the hourly cap is reached, sign-up fails
  with `over_email_send_rate_limit`. For public sign-ups, configure custom SMTP
  (or a Send Email hook) in Supabase and raise the email limit under
  **Authentication > Rate Limits** before launch.
- Configure confirmation and password-reset templates, set the Site URL to the
  canonical `NEXT_PUBLIC_APP_URL`, register the sign-in/sign-up and
  `/auth/callback?flow=recovery` redirect URL in the allowlist, and enable abuse
  protection. Without a
  configured sender, `/api/auth/sign-up` returns a generic
  "Could not create account." response; inspect the Vercel function logs for
  `Supabase sign-up failed` to see the status, error code, and request ID.
- Verify production sessions use HTTPS, secure cookies, suitable SameSite
  behavior, and reviewed session lifetimes.
- Inspect deployed response headers and test the CSP against all required
  application flows. Do not add broad CSP exceptions without browser evidence.
- Confirm production `script-src` does not include `'unsafe-eval'`; it is only
  enabled for local development to support React diagnostics.

## Database release and recovery

- Apply migrations in filename order to a disposable/staging project first.
- Review the migration diff, grants, RLS policies, function signatures, and
  data-impact before production approval.
- Run migrations from a trusted CI/deployment environment with protected
  credentials; do not expose `DATABASE_URL` to client builds or pull-request
  jobs.
- Define backup retention and point-in-time recovery for the selected Supabase
  plan. Record an owner, recovery objectives, and an escalation path.
- Perform and document a restore drill in an isolated project before launch.
- Do not assume a migration rollback is safe when it can discard or transform
  data; prepare and review a forward-recovery plan.

## Abuse protection and observability

- Add hosting-edge/WAF limits for sign-in, sign-up, staff setup, invitations,
  and financial mutations. Database attempt counters are not DDoS protection.
- Alert on authentication abuse, repeated authorization failures, elevated
  API/database errors, failed migrations, and backup/recovery failures.
- Use structured server logs with request IDs. Redact credentials, auth
  tokens, database URLs, and unnecessary personal or financial data.
- Configure an error-reporting destination and verify that source maps and
  captured request data follow the project's privacy requirements.

## Legal and launch review

- Obtain legal/privacy review of the draft Privacy Policy, Terms of Service,
  and Data Security page before public launch.
- Confirm support contacts, data-retention/deletion practices, incident
  response ownership, and applicable jurisdictional requirements.

## Current repository automation

`.github/workflows/ci.yml` runs type-checking, lint, unit tests, and a production
build on pushes and pull requests with nonfunctional placeholder values. It
does not deploy the application, apply database migrations, or access
production secrets.
