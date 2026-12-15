# V111.2 — Consolidation Premium
- V111 online switching remains PIN-free. The V111.1 branch requiring a second PIN is not merged.
- Offline PIN-free switching is not enabled: existing per-shop encrypted grants require their PIN, so removal requires a separate secure enrollment design.
- Existing group report RPC remains the source of financial totals. New stock/cash fields are optional and displayed as unavailable until server support is deployed.
- No new database changes in this commit.
