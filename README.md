# Kalista Houses Marketplace

A boutique marketplace for pre-built Adopt Me house designs. Buyers browse listings and submit order requests; sellers manage listings and coordinate manual in-game handoffs; administrators oversee the marketplace.

- **Frontend:** `index.html`, `app.js`, `styles.css` (vanilla HTML/CSS/JavaScript)
- **API:** Node.js Vercel serverless function at `api/index.js`, with route and domain logic in `lib/`
- **Database:** Neon PostgreSQL
- **Hosting:** GitHub + Vercel

See `VERCEL.md` for deployment and environment setup. Existing user, listing and order records are retained by the additive schema changes.
