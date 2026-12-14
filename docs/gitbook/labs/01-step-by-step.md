---
hide:
  - toc
---

# SQL step by step

Build confidence with **six units and 30 short activities**. Start with a few rows, inspect each result, and gradually combine the ideas in a complete query. Follow the recommended order or choose the topic you need today.

Your drafts and progress stay in this browser. You can open hints and explained solutions at any time; the path distinguishes practice with help from independently solved checkpoints.

<div data-sql-steps markdown="1">
<div data-steps-fallback markdown="1">

## Your learning path

| Unit | Start with | Work toward |
|---|---|---|
| 1 · Values and missing data | Predict `NULL` and use `COALESCE` | Choose values with `CASE` and protect division with `NULLIF` |
| 2 · From rows to summaries | Follow rows through a join | Count orders and summarize customers at the correct grain |
| 3 · Build with CTEs | Name one query result with `WITH` | Connect item, order, and customer calculations |
| 4 · Understand windows | Compare `GROUP BY` with `OVER` | Calculate partition totals and rankings with ties |
| 5 · Follow a sequence | Choose a window order and use `LAG` | Calculate running totals and moving averages; compare frames |
| 6 · Combine and transfer | Put the parts together | Solve five challenges and return to the Lab 1 questions |

The first five units move through prediction, completing SQL, modifying a query, repairing a mistake, and an independent checkpoint. The final unit combines those skills. Early activities use a small synthetic practice dataset; later activities use the lab data. Alternative cases make missing values, ties, and empty groups visible.

## Try a small example: a missing discount

Under the lab's business rule, a missing discount means no discount. Before running the query, predict the value of each expression:

```sql
SELECT 100 * (1 - NULL::numeric / 100.0) AS without_fallback,
       100 * (1 - COALESCE(NULL::numeric, 0) / 100.0) AS line_revenue;
```

The first expression returns `NULL`. The second returns **100**: `COALESCE` chooses the first non-NULL argument, so the discount becomes zero. This changes a value in the result; it does not change the stored data. A fallback should match the question: a missing previous order is not the same as an order worth zero.

## Name an intermediate result

This example contains its own tiny dataset. First read the rows inside `VALUES`, then predict the two rows returned by the outer query:

```sql
WITH order_totals(order_id, revenue) AS (
    VALUES (101, 300), (102, 200), (103, 200)
)
SELECT order_id, revenue
FROM order_totals
WHERE revenue < 300
ORDER BY order_id;
```

The CTE gives the three-row result the name `order_totals` for this statement. The outer query reads that result and returns orders **102** and **103**, each with revenue **200**. It does not create a permanent table or promise a particular physical execution strategy.

## Continue practicing

Interactive SQL execution, checking, and saved progress require JavaScript. The examples above also run in the [optional Codespace SQL environment](01-tutorial-practice.md#2-optional-start-the-lab-in-a-codespace). They contain their own values and do not require loading the small practice dataset into your lab database.

Use [the lab's tables and business rules](01-relational-sql.md#the-labs-data) for the customer/order schema, [Useful SQL patterns](01-useful-sql.md) for short runnable examples, and [Window functions](01-window-functions.md) for partitions, ordering, and frames. When ready, apply the ideas in [Tutorial & practice](01-tutorial-practice.md#lab01-practice).

</div>
<noscript>Enable JavaScript to open the 30 interactive activities. The learning outline, worked examples, and links above remain available.</noscript>
</div>
