// Postgres schema. Runs automatically on first request, and can also be pasted into the Neon SQL editor.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id BIGSERIAL PRIMARY KEY,
     email TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     role TEXT NOT NULL CHECK (role IN ('buyer','seller','admin')),
     display_name TEXT NOT NULL DEFAULT '',
     roblox_username TEXT NOT NULL DEFAULT '',
     contact TEXT NOT NULL DEFAULT '',
     avatar_data TEXT NOT NULL DEFAULT '',
     session_version INTEGER NOT NULL DEFAULT 0,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS is_online BOOLEAN NOT NULL DEFAULT false`,
  `CREATE INDEX IF NOT EXISTS users_presence_idx ON users (is_online, last_seen_at DESC)`,
  `CREATE TABLE IF NOT EXISTS listings (
     id BIGSERIAL PRIMARY KEY,
     seller_id BIGINT NOT NULL REFERENCES users(id),
     name TEXT NOT NULL,
     price INTEGER NOT NULL CHECK (price > 0),
     type TEXT NOT NULL,
     theme TEXT NOT NULL DEFAULT '',
     description TEXT NOT NULL DEFAULT '',
     availability TEXT NOT NULL DEFAULT 'Available' CHECK (availability IN ('Available','Reserved','Sold','On hold')),
     images JSONB NOT NULL DEFAULT '[]'::jsonb,
     featured BOOLEAN NOT NULL DEFAULT false,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `ALTER TABLE listings ADD COLUMN IF NOT EXISTS availability TEXT NOT NULL DEFAULT 'Available'`,
  `CREATE INDEX IF NOT EXISTS listings_seller_idx ON listings (seller_id)`,
  `CREATE TABLE IF NOT EXISTS orders (
     id TEXT PRIMARY KEY,
     buyer_id BIGINT NOT NULL REFERENCES users(id),
     seller_id BIGINT NOT NULL REFERENCES users(id),
     status TEXT NOT NULL,
     payment_method TEXT NOT NULL,
     note TEXT NOT NULL DEFAULT '',
     total INTEGER NOT NULL CHECK (total > 0),
     buyer_roblox TEXT NOT NULL,
     buyer_contact TEXT NOT NULL DEFAULT '',
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS orders_buyer_idx ON orders (buyer_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS orders_seller_idx ON orders (seller_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS order_items (
     id BIGSERIAL PRIMARY KEY,
     order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
     listing_id BIGINT REFERENCES listings(id) ON DELETE SET NULL,
     house_name TEXT NOT NULL,
     house_type TEXT NOT NULL DEFAULT '',
     house_theme TEXT NOT NULL DEFAULT '',
     unit_price INTEGER NOT NULL CHECK (unit_price > 0)
   )`,
  `ALTER TABLE order_items ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 99)`,
  `CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id)`,
  `CREATE TABLE IF NOT EXISTS order_status_history (
     id BIGSERIAL PRIMARY KEY,
     order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
     from_status TEXT NOT NULL DEFAULT '',
     to_status TEXT NOT NULL,
     actor_id BIGINT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS idempotency_keys (
     user_id BIGINT NOT NULL REFERENCES users(id),
     idem_key TEXT NOT NULL,
     response JSONB NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, idem_key)
   )`,
  `CREATE TABLE IF NOT EXISTS audit_log (
     id BIGSERIAL PRIMARY KEY,
     actor_id BIGINT,
     action TEXT NOT NULL,
     detail TEXT NOT NULL DEFAULT '',
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS messages (
     id BIGSERIAL PRIMARY KEY,
     sender_id BIGINT NOT NULL REFERENCES users(id),
     recipient_id BIGINT NOT NULL REFERENCES users(id),
     body TEXT NOT NULL,
     read_at TIMESTAMPTZ,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS messages_pair_idx ON messages (sender_id, recipient_id, id)`,
  `CREATE INDEX IF NOT EXISTS messages_recipient_idx ON messages (recipient_id, read_at)`,
  `CREATE TABLE IF NOT EXISTS notifications (
     id BIGSERIAL PRIMARY KEY,
     user_id BIGINT NOT NULL REFERENCES users(id),
     body TEXT NOT NULL,
     link TEXT NOT NULL DEFAULT '',
     read_at TIMESTAMPTZ,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, read_at)`,
  `CREATE TABLE IF NOT EXISTS wishlists (
     user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     listing_id BIGINT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, listing_id)
   )`,
  `CREATE INDEX IF NOT EXISTS wishlists_listing_idx ON wishlists (listing_id)`,
  `CREATE TABLE IF NOT EXISTS reviews (
     id BIGSERIAL PRIMARY KEY,
     order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
     buyer_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     listing_id BIGINT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
     rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
     body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1200),
     status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
     moderated_by BIGINT REFERENCES users(id),
     moderated_at TIMESTAMPTZ,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     UNIQUE (order_id, listing_id)
   )`,
  `CREATE INDEX IF NOT EXISTS reviews_listing_status_idx ON reviews (listing_id,status,created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS custom_house_requests (
     id BIGSERIAL PRIMARY KEY,
     buyer_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     house_type TEXT NOT NULL,
     theme TEXT NOT NULL,
     budget INTEGER NOT NULL CHECK (budget > 0),
     description TEXT NOT NULL,
     contact_method TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','closed')),
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS announcements (
     id BIGSERIAL PRIMARY KEY,
     author_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
     title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
     category TEXT NOT NULL DEFAULT 'Update',
     body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 6000),
     pinned BOOLEAN NOT NULL DEFAULT false,
     published BOOLEAN NOT NULL DEFAULT true,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS announcements_public_idx ON announcements (published,pinned,created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS shop_settings (
     id SMALLINT PRIMARY KEY CHECK (id = 1),
     status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','busy','closed')),
     message TEXT NOT NULL DEFAULT '',
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `INSERT INTO shop_settings (id,status,message) VALUES (1,'open','')
   ON CONFLICT (id) DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
     bucket TEXT PRIMARY KEY,
     window_start BIGINT NOT NULL,
     hits BIGINT NOT NULL
   )`,
  // Bound storage growth from login attempts against many distinct email addresses.
  `DELETE FROM rate_limits WHERE window_start < EXTRACT(EPOCH FROM now())::bigint - 86400`,
];

module.exports = { SCHEMA };
