# Resource Budget Regression Tests

Contract changes can quietly raise the CPU and memory cost of a call, which
makes transactions more expensive for buyers and creators. These tests measure
the main entry points with the soroban-sdk test budget
(`env.cost_estimate().budget()`) and fail when a call becomes noticeably more
expensive.

## What is measured

| Entry point                            | Test                                                    |
| -------------------------------------- | ------------------------------------------------------- |
| `material_registry.register_material`  | `material-registry/src/test/budget.rs::budget_register_material` |
| `material_registry.update_sale_terms`  | `material-registry/src/test/budget.rs::budget_update_sale_terms` |
| `purchase_manager.purchase`            | `purchase-manager/src/test/budget.rs::budget_purchase`  |
| `purchase_manager.refund_purchase`     | `purchase-manager/src/test/budget.rs::budget_refund_purchase` |

Each test sets up state, then measures exactly one top-level contract call:
CPU instructions and memory bytes, including any nested cross-contract calls.
The host resets the budget tracker before every top-level invocation, so setup
calls don't count.

The registration test measures a steady-state registration: the asset allowlist
is already active, so its checks are included. Purchase and refund use the mock
registry and mock asset from the purchase-manager test module.

## Thresholds

Baselines are checked in next to each crate:

- `contracts/material-registry/budget_baselines.txt`
- `contracts/purchase-manager/budget_baselines.txt`

Each line is `<entry_point> <cpu_instructions> <memory_bytes>`. A test fails
when either measured value is more than **10%** above its baseline
(`HEADROOM_PERCENT` in `src/test/budget_support.rs`).

If an entry point has no baseline yet, the test prints its measurement and a
warning instead of failing, so a new entry point can be added before its
baseline is recorded.

## Running

```bash
cd soroban
cargo test --workspace --lib budget_ -- --nocapture --test-threads=1
```

`--nocapture` shows the measured values, for example:

```
[budget] purchase_manager.purchase: cpu_instructions=... memory_bytes=...
```

CI runs the same command in the **Contracts CI** workflow
(`.github/workflows/contracts.yml`).

## Updating thresholds on purpose

Raise a baseline only when the cost increase is expected and justified, for
example when a new validation step or a new storage entry is added.

1. Re-record the baselines:

   ```bash
   cd soroban
   UPDATE_BUDGET_BASELINES=1 cargo test --workspace --lib budget_ -- --nocapture --test-threads=1
   ```

   This rewrites `budget_baselines.txt` in each crate with the current
   measurements.
2. Review the diff of `budget_baselines.txt`. Only the entry points you meant
   to change should move.
3. Commit the updated files and say in the PR description **why** the cost
   went up, with the before/after numbers from the diff.

When a change makes a call cheaper, re-record too, so the lower cost becomes
the new baseline and later regressions are caught sooner.

Never raise the headroom percentage to make a failing test pass.

## Caveats

- Tests run the contracts as native Rust, not Wasm. The figures are
  **relative regression signals**, not on-chain costs: VM instantiation and Wasm
  execution are not included, and CPU and memory are usually underestimated
  compared with running on the network.
- Measurements are deterministic for the same code, inputs and soroban-sdk
  version. Upgrading `soroban-sdk` can move every number; re-record the
  baselines in the same PR as the upgrade.
