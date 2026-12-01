// Creates the first admin account. Run it on your computer with the Neon connection string:
//   DATABASE_URL="postgresql://..." node scripts/create-admin.js you@example.com "long-password" "Your Name"
const bcrypt = require('bcryptjs');
const { ensureSchema, run } = require('../lib/db');
const u = require('../lib/util');

(async () => {
  const [email, password, name = 'Kalista Houses Admin'] = process.argv.slice(2);
  if (!email || !u.validEmail(email.toLowerCase()) || !u.validPassword(password)) {
    console.error('Usage: node scripts/create-admin.js you@example.com "password-12-to-72-bytes" ["Display Name"]');
    process.exit(1);
  }
  await ensureSchema();
  const existing = await run('SELECT id FROM users WHERE email = ?', [email.toLowerCase()]);
  if (existing.length) {
    console.error('That email already has an account.');
    process.exit(1);
  }
  const rows = await run(
    "INSERT INTO users (email, password_hash, role, display_name) VALUES (?,?,'admin',?) RETURNING id",
    [email.toLowerCase(), await bcrypt.hash(password, 12), name.trim()],
  );
  console.log(`Admin account created (user id ${rows[0].id}).`);
  process.exit(0);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
