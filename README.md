# Petal Plaza House Marketplace

A house marketplace for Adopt Me style house builds. Buyers browse and request houses, sellers manage their listings and orders, and admins oversee everything.

- **Frontend:** `index.html`, `app.js`, `styles.css`
- **API:** Node.js, running as one Vercel serverless function (`api/[...slug].js`), with logic in `lib/`
- **Database:** Neon (hosted Postgres)
- **Hosting:** GitHub + Vercel

See `VERCEL.md` for deployment steps.

## Local setup
```
npm install
DATABASE_URL="postgresql://..." node scripts/create-admin.js you@example.com "a-long-password" "Your Name"
```
