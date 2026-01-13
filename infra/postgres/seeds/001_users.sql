-- Seed users with bcrypt hashes generated in-DB (pgcrypto, blowfish "bf")
-- Password for both users: "password"

INSERT INTO users (id, email, password_hash, role)
VALUES
(
  '11111111-1111-1111-1111-111111111111',
  'user@test.com',
  crypt('password', gen_salt('bf')),
  'USER'
),
(
  '22222222-2222-2222-2222-222222222222',
  'admin@test.com',
  crypt('password', gen_salt('bf')),
  'ADMIN'
)
ON CONFLICT (email) DO NOTHING;


