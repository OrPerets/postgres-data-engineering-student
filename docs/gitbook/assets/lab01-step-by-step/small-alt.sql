-- A second synthetic case: changed amounts, discounts, dates and city membership.
-- Customer 4 still has no orders; order 106 is still completed without lines.
INSERT INTO customers (customer_id, full_name, city) VALUES
(1, 'Dana', 'Haifa'), (2, 'Noam', 'Haifa'), (3, 'Maya', 'Haifa'), (4, 'Lior', NULL);
INSERT INTO orders (order_id, customer_id, order_date, status) VALUES
(101, 1, '2026-02-06', 'completed'),
(102, 1, '2026-01-04', 'completed'),
(103, 1, '2026-02-06', 'completed'),
(104, 1, '2026-03-02', 'completed'),
(105, 2, '2026-01-11', 'completed'),
(106, 2, '2026-01-11', 'completed'),
(107, 3, '2026-01-16', 'cancelled'),
(108, 3, '2026-03-16', 'completed');
INSERT INTO order_items (order_id, line_no, product_name, category, quantity, unit_price, discount_pct) VALUES
(101, 1, 'Novel', 'books', 2, 40, NULL),
(101, 2, 'Mouse', 'electronics', 1, 120, 0),
(102, 1, 'Desk', 'home', 1, 300, 100),
(103, 1, 'Lamp', 'home', 2, 125, 20),
(104, 1, 'Gift book', 'books', 3, 25, 0),
(105, 1, 'Desk', 'home', 1, 500, 5),
(107, 1, 'Novel', 'books', 1, 0, 0),
(108, 1, 'Lamp', 'home', 1, 100, NULL);
