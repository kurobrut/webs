# Kalista Houses security and recovery

## What the application enforces

- Passwords are hashed with bcrypt (12 rounds) and must be at least 12 characters.
- Sessions are signed with `SESSION_SECRET`, expire after seven days, use HttpOnly/SameSite cookies, and are checked against the user's current session version on each authenticated request.
- Mutating API requests require JSON and an exact same-origin `Origin`; cross-site Fetch Metadata requests are rejected.
- API JSON responses are marked `no-store` so account and order data are not cached by browsers or shared proxies.
- Registration, failed login attempts, and messaging use database-backed rate limits. Rate-limit increments are atomic across serverless instances and old buckets are periodically removed.
- Seller ownership and administrator permissions are enforced by API handlers, not only by hidden dashboard controls.
- Listing images are restricted to supported raster formats and checked against their file signatures.
- Production responses include HSTS, anti-framing, MIME-sniffing and cross-origin opener policy headers.

## Required Vercel environment variables

Set these under **Vercel → Project → Settings → Environment Variables** for Production (and Preview only if Preview uses a separate test database):

- `DATABASE_URL`: Neon connection string for the application.
- `SESSION_SECRET`: at least 32 random bytes. Generate with `openssl rand -hex 32`.
- `DISCORD_WEBHOOK_URL`: optional. Treat it as a credential if configured.

Never put real values in Git, issue comments, screenshots or chat. Rotate a credential immediately if it was exposed. Changing `SESSION_SECRET` invalidates all existing sessions, so users will need to sign in again.

## Configure encrypted daily backups

The GitHub Actions workflow `.github/workflows/database-backup.yml` runs daily at **03:00 Philippines time** and can also be started manually from **GitHub → Actions → Encrypted Neon database backup → Run workflow**.

Add these repository Actions secrets under **GitHub → Settings → Secrets and variables → Actions**:

1. `NEON_DATABASE_URL`: use the Neon direct (non-pooled) connection string with SSL enabled. This is used only by the backup workflow.
2. `BACKUP_ENCRYPTION_KEY`: generate a separate encryption key with `openssl rand -hex 32`. Store it in a password manager. Do not reuse `SESSION_SECRET`.

The workflow creates a PostgreSQL custom-format dump, checks that it can be listed by `pg_restore`, encrypts it with AES-256-CBC and PBKDF2, and uploads only the encrypted dump plus checksum as a GitHub Actions artifact. Artifacts are retained for 30 days. The first backup is **not active until both secrets are configured and a manual workflow run succeeds**.

Keep a second copy of important backups in a separate secure storage location if the shop needs recovery beyond the 30-day artifact retention window. Restrict repository Actions/artifact access to trusted maintainers.

### Verify a downloaded backup

Download the artifact from a successful workflow run, then verify and decrypt it locally:

```sh
sha256sum -c kalista-houses.dump.enc.sha256
export BACKUP_ENCRYPTION_KEY='the-key-from-your-password-manager'
openssl enc -d -aes-256-cbc -pbkdf2 -iter 250000 \
  -in kalista-houses.dump.enc -out kalista-houses.dump \
  -pass env:BACKUP_ENCRYPTION_KEY
pg_restore --list kalista-houses.dump
```

Do not paste the encryption key into a shared terminal, commit the decrypted dump, or upload it to a public location.

### Restore drill

1. Create a separate empty Neon database for recovery testing. Do not test restore over the live production database.
2. Set `RESTORE_DATABASE_URL` to that test database's direct SSL connection string.
3. Restore the dump using a PostgreSQL 17 client:

```sh
pg_restore --no-owner --no-acl --clean --if-exists \
  --dbname="$RESTORE_DATABASE_URL" kalista-houses.dump
```

4. Verify tables and representative account/listing/order counts in the test database.
5. Run the site's smoke tests against a staging deployment pointed at the restored test database.
6. Delete the test database when the drill is complete.

A backup is useful only if it can be restored. Run this drill after the first successful backup and periodically thereafter.

## CI and regression checks

Every push or pull request to the protected branches runs:

- JavaScript syntax checks.
- Node's built-in security regression tests.
- An npm audit of production dependencies (high and critical findings fail the check).
- Headless Chromium mobile checkout tests at 390px and 320px viewport widths.
- Scheduled CodeQL static analysis for JavaScript/TypeScript.

Dependabot checks npm dependencies and GitHub Actions weekly. Review and merge safe updates promptly; investigate any audit failure before deploying.

## Production release checklist

- [ ] Confirm the GitHub Actions CI check passed.
- [ ] Confirm the Vercel deployment succeeded.
- [ ] Confirm `/api/health` reports database and session configuration as true (do not expose environment values).
- [ ] Test buyer registration/login/logout and password change using test accounts.
- [ ] Test seller listing create/edit/delete permissions using a seller test account.
- [ ] Test buyer checkout with a low-value test listing in a staging database; verify duplicate submission is idempotent.
- [ ] Test order status permissions using the buyer, owning seller and admin test accounts.
- [ ] Test messages, vouches, announcements and profile photo upload.
- [ ] Check mobile layout at 390px and 320px widths, including cart, checkout dialog and order confirmation.
- [ ] Confirm a recent encrypted backup exists and the restore drill is documented.

Do not use real customer accounts or real payments for checkout tests. Kalista Houses coordinates manual in-game handoffs; the site does not process or verify payments.
