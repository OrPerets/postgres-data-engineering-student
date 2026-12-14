-- Tiny synthetic teaching data; separate from the original Lab 1 sample.
-- Four customers, eight orders and eight item lines. Customer 4 has no orders.
INSERT INTO customers (customer_id, full_name, city) VALUES
(1, 'Dana', 'Haifa'), (2, 'Noam', 'Haifa'), (3, 'Maya', NULL), (4, 'Lior', 'Jerusalem');
INSERT INTO orders (order_id, customer_id, order_date, status) VALUES
(101, 1, '2026-01-05', 'completed'),
(102, 1, '2026-02-05', 'completed'),
(103, 1, '2026-02-05', 'completed'),
(104, 1, '2026-03-01', 'completed'),
(105, 2, '2026-01-10', 'completed'),
(106, 2, '2026-03-10', 'completed'),
(107, 3, '2026-01-15', 'pending'),
(108, 3, '2026-03-15', 'completed');
INSERT INTO order_items (order_id, line_no, product_name, category, quantity, unit_price, discount_pct) VALUES
(101, 1, 'Novel', 'books', 1, 100, NULL),
(101, 2, 'Mouse', 'electronics', 1, 200, 0),
(102, 1, 'Desk', 'home', 1, 250, 20),
(103, 1, 'Lamp', 'home', 2, 100, 0),
(104, 1, 'Gift book', 'books', 1, 50, 100),
(105, 1, 'Desk', 'home', 1, 700, 0),
(107, 1, 'Novel', 'books', 1, 80, NULL),
(108, 1, 'Lamp', 'home', 1, 0, 0);
-- Completed order 106 has no item lines. Orders 102 and 103 are date peers.
