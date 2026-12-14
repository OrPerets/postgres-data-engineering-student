-- Additional synthetic cases for this learning module only.
-- The original lab sample and existing practice answers are not changed.
INSERT INTO customers (customer_id, full_name, city) VALUES
(90, 'Practice No Orders', 'Haifa'),
(91, 'Practice Empty Order', 'Tel Aviv'),
(92, 'Practice Tied Revenue', 'Tel Aviv');
INSERT INTO orders (order_id, customer_id, order_date, status) VALUES
(901, 91, '2026-01-04', 'completed'),
(902, 91, '2026-03-04', 'completed'),
(903, 92, '2026-02-05', 'completed'),
(904, 92, '2026-02-05', 'completed'),
(905, 1, '2026-01-01', 'completed');
INSERT INTO order_items (order_id, line_no, product_name, category, quantity, unit_price, discount_pct) VALUES
(902, 1, 'Practice Lamp', 'home', 1, 125, NULL),
(903, 1, 'Practice Book', 'books', 2, 150, 0),
(904, 1, 'Practice Mouse', 'electronics', 1, 300, 0),
(905, 1, 'Practice Gift', 'books', 1, 10, 100);
-- Order 901 has no lines. Customer 92 ties existing Tel Aviv totals of 600.
