-- Seed products (UUID ids)

INSERT INTO products (id, name, price_cents, stock)
VALUES
('aaaa1111-1111-1111-1111-111111111111', 'iPhone 15', 79999, 10),
('bbbb2222-2222-2222-2222-222222222222', 'MacBook Air', 119999, 5),
('cccc3333-3333-3333-3333-333333333333', 'AirPods Pro', 24999, 25),
('dddd4444-4444-4444-4444-444444444444', 'Apple Watch', 45999, 15)
ON CONFLICT (id) DO NOTHING;


