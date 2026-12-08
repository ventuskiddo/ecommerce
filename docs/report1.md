before
| check\_no | description | n |
| :--- | :--- | :--- |
| C1 | Multiple captured payments per order | 71 |
| C2 | Webhook event processed more than once | 234 |
| C3 | Captured amount &lt;&gt; order total on paid+ orders | 77 |
| C4 | Paid order already refunded/restocked | 28 |
| C5 | Duplicate or regressed shipments | 105 |
| C6 | Order shipped while shipment delivered | 7 |
| C7 | products.stock &lt;&gt; ledger | 26 |
| C8 | Negative stock | 3 |
| C9 | Stale expiry / late pay stock leak | 85 |

after
| check\_no | description | n |
| :--- | :--- | :--- |
| C1 | Multiple captured payments per order | 0 |
| C2 | Webhook event processed more than once | 0 |
| C3 | Captured amount &lt;&gt; order total on paid+ orders | 0 |
| C4 | Paid order already refunded/restocked | 0 |
| C5 | Duplicate or regressed shipments | 0 |
| C6 | Order shipped while shipment delivered | 0 |
| C7 | products.stock &lt;&gt; ledger | 19 |
| C8 | Negative stock | 2 |
| C9 | Stale expiry / late pay stock leak | 36 |
