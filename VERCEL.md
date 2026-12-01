# Deploy Petal Plaza to GitHub + Vercel (with Neon Postgres)

The site has three parts: the static frontend (`index.html`, `app.js`, `styles.css`), the API as Vercel serverless functions (`api/[...slug].js` plus `lib/`), and a Neon Postgres database. The tables are created automatically the first time the API runs.

## 1. Create the database (Neon, free tier)
1. Sign up at neon.com and create a project.
2. Open **Connect**, copy the connection string (it starts with `postgresql://` and ends with `sslmode=require`). Keep it private.

## 2. Put the code on GitHub
1. On github.com, create an empty repository (for example `kurobrut/webs`, without a README).
2. From the project folder on your computer:
   ```
   git remote add origin https://github.com/kurobrut/webs.git
   git push -u origin main
   ```
   (If your remote already exists, use `git push` only.)

## 3. Import into Vercel
1. Sign up at vercel.com with your GitHub account.
2. **Add New → Project**, choose the GitHub repo, and click **Deploy**. Leave the build settings at their defaults (no build command, no output directory).
3. Before the first deploy finishes, add these under **Settings → Environment Variables** (or redeploy after adding them):
   - `DATABASE_URL`: the Neon connection string
   - `SESSION_SECRET`: a random string of 32 or more characters (generate one with `openssl rand -hex 32`, or any password generator)
   - `DISCORD_WEBHOOK_URL`: optional
4. Under **Deployments**, redeploy so the variables take effect.

## 4. Create the admin account
Run this on your computer, from the project folder, using the same Neon connection string:
```
npm install
DATABASE_URL="postgresql://..." node scripts/create-admin.js you@example.com "a-long-password" "Your Name"
```

## 5. Connect kalihouses.store
1. In Vercel, open the project → **Settings → Domains**, add `kalihouses.store` and `www.kalihouses.store`. Vercel shows the records to add.
2. In Cloudflare (or your DNS), add the records Vercel shows. With Cloudflare, use **DNS only** (grey cloud) for these records.
3. Once Vercel shows the domain as valid, open https://kalihouses.store.

## Limits to know about
- **Photo size:** Vercel caps each request at about 4.5 MB. A listing save therefore holds a few photos, not eight large ones. Keep photos small (about 1 MB each, or less). Larger photo support needs Vercel Blob storage, which I can add later.
- **Cold starts:** The first request after a quiet period can take a second or two.
- **Logins:** The first login after a deploy may be slower while the password checks warm up.

## If something breaks
- `https://kalihouses.store/api/auth/me` should return `{"user":null}`. If it returns an error, open the project's **Logs** in Vercel.
- "DATABASE_URL is not set" means the environment variable is missing or you didn't redeploy after adding it.
- "SESSION_SECRET must be set" means it's missing or shorter than 32 characters.
