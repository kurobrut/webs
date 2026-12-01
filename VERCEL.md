# Deploy Kalista Houses

The site uses a static frontend (`index.html`, `app.js`, `styles.css`), a Vercel serverless API (`api/index.js` plus `lib/`), and Neon PostgreSQL. Tables are created by the existing schema initializer; new marketplace tables are additive.

## Environment variables
Set these in Vercel → Project → Settings → Environment Variables:
- `DATABASE_URL`: Neon PostgreSQL connection string with SSL enabled.
- `SESSION_SECRET`: random secret of at least 32 characters (for example, generate with `openssl rand -hex 32`).
- `DISCORD_WEBHOOK_URL`: optional order notification webhook.

Do not commit secrets or share the database URL. Redeploy after changing environment variables.

## Admin account
From the project folder:
```sh
npm install
DATABASE_URL="postgresql://..." node scripts/create-admin.js you@example.com "a-long-password" "Your Name"
```
Keep the password private. Existing admin accounts remain unchanged.

## Domain
In Vercel → Settings → Domains, configure `kalihouses.store` and optionally `www.kalihouses.store`. Add the DNS records Vercel specifies. Do not change production DNS until the preview branch has been reviewed and tested.

## Image limits and storage
Listing screenshots are currently stored as base64 data URLs in PostgreSQL JSONB. Requests are subject to Vercel's request-body limit. This is suitable only for modest image sizes; production-scale image hosting should move to object storage such as Vercel Blob or another private/public asset store with upload validation.

## Verification
After deployment, test `/api/health`, login, listing browse, a test buyer order, seller status updates, messages, notifications, and admin access. Use a staging database for tests; do not test order flows using real customer accounts or payments.
