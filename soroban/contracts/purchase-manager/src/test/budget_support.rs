//! Shared helpers for the resource budget regression tests.
//!
//! Baselines live in `budget_baselines.txt` next to this crate's
//! `Cargo.toml`. Each measured entry point must stay within the recorded
//! baseline plus [`HEADROOM_PERCENT`]. See `soroban/BUDGET_REGRESSION.md` for
//! how to update baselines when a cost increase is intentional.

extern crate std;

use soroban_sdk::Env;
use std::collections::BTreeMap;
use std::string::{String, ToString};
use std::sync::Mutex;

/// Allowed growth over the recorded baseline before a test fails.
pub const HEADROOM_PERCENT: u64 = 10;

const BASELINE_FILE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/budget_baselines.txt");
const UPDATE_ENV_VAR: &str = "UPDATE_BUDGET_BASELINES";

/// Serialises reads and writes of the baseline file across parallel tests.
static BASELINE_LOCK: Mutex<()> = Mutex::new(());

/// CPU instructions and memory bytes metered for one top-level invocation.
#[derive(Clone, Copy, Debug)]
pub struct Cost {
    pub cpu_instructions: u64,
    pub memory_bytes: u64,
}

/// Runs `invoke` (a single top-level contract call) and returns its cost.
///
/// The host resets the budget tracker before every top-level invocation, so
/// the values read afterwards cover only that call, including any nested
/// contract calls it makes. The limit is lifted first so the measurement
/// itself can never trip the default budget.
pub fn measure<T>(env: &Env, invoke: impl FnOnce() -> T) -> (T, Cost) {
    env.cost_estimate().budget().reset_unlimited();
    let output = invoke();
    let budget = env.cost_estimate().budget();
    let cost = Cost {
        cpu_instructions: budget.cpu_instruction_cost(),
        memory_bytes: budget.memory_bytes_cost(),
    };
    (output, cost)
}

/// Upper bound allowed for a baseline value.
pub fn threshold(baseline: u64) -> u64 {
    baseline.saturating_add(baseline.saturating_mul(HEADROOM_PERCENT) / 100)
}

/// Compares `cost` with the recorded baseline for `entry_point`.
///
/// - With `UPDATE_BUDGET_BASELINES=1`, records `cost` as the new baseline.
/// - With a recorded baseline, fails if either dimension exceeds it by more
///   than [`HEADROOM_PERCENT`].
/// - With no recorded baseline, prints the measurement and how to record it.
pub fn assert_within_budget(entry_point: &str, cost: Cost) {
    let _guard = BASELINE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    std::println!(
        "[budget] {entry_point}: cpu_instructions={} memory_bytes={}",
        cost.cpu_instructions,
        cost.memory_bytes
    );

    let mut baselines = read_baselines();

    if update_requested() {
        baselines.insert(entry_point.to_string(), cost);
        write_baselines(&baselines);
        std::println!("[budget] {entry_point}: baseline updated in {BASELINE_FILE}");
        return;
    }

    let Some(baseline) = baselines.get(entry_point).copied() else {
        std::println!(
            "[budget] WARNING: no baseline recorded for `{entry_point}`; the threshold is not \
             enforced. Record one with `{UPDATE_ENV_VAR}=1 cargo test budget_` (see \
             soroban/BUDGET_REGRESSION.md)."
        );
        return;
    };

    let cpu_limit = threshold(baseline.cpu_instructions);
    let mem_limit = threshold(baseline.memory_bytes);

    assert!(
        cost.cpu_instructions <= cpu_limit,
        "`{entry_point}` CPU instructions regressed: measured {}, baseline {}, limit {} \
         (+{HEADROOM_PERCENT}%). If this increase is intended, re-record baselines with \
         `{UPDATE_ENV_VAR}=1 cargo test budget_` and explain why in the PR.",
        cost.cpu_instructions,
        baseline.cpu_instructions,
        cpu_limit
    );
    assert!(
        cost.memory_bytes <= mem_limit,
        "`{entry_point}` memory bytes regressed: measured {}, baseline {}, limit {} \
         (+{HEADROOM_PERCENT}%). If this increase is intended, re-record baselines with \
         `{UPDATE_ENV_VAR}=1 cargo test budget_` and explain why in the PR.",
        cost.memory_bytes,
        baseline.memory_bytes,
        mem_limit
    );
}

fn update_requested() -> bool {
    std::env::var(UPDATE_ENV_VAR)
        .map(|value| value == "1")
        .unwrap_or(false)
}

fn read_baselines() -> BTreeMap<String, Cost> {
    let contents = match std::fs::read_to_string(BASELINE_FILE) {
        Ok(contents) => contents,
        Err(_) => return BTreeMap::new(),
    };

    let mut baselines = BTreeMap::new();
    for (index, line) in contents.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let parts: std::vec::Vec<&str> = line.split_whitespace().collect();
        assert!(
            parts.len() == 3,
            "{BASELINE_FILE}:{}: expected `<entry_point> <cpu_instructions> <memory_bytes>`",
            index + 1
        );
        let parse = |value: &str| -> u64 {
            value.parse().unwrap_or_else(|_| {
                panic!("{BASELINE_FILE}:{}: `{value}` is not a number", index + 1)
            })
        };
        baselines.insert(
            parts[0].to_string(),
            Cost {
                cpu_instructions: parse(parts[1]),
                memory_bytes: parse(parts[2]),
            },
        );
    }
    baselines
}

fn write_baselines(baselines: &BTreeMap<String, Cost>) {
    let mut contents = String::from(
        "# Soroban resource budget baselines (native test execution).\n\
         # Generated by `UPDATE_BUDGET_BASELINES=1 cargo test budget_`; see\n\
         # soroban/BUDGET_REGRESSION.md before editing.\n\
         # entry_point cpu_instructions memory_bytes\n",
    );
    for (entry_point, cost) in baselines {
        contents.push_str(&std::format!(
            "{entry_point} {} {}\n",
            cost.cpu_instructions,
            cost.memory_bytes
        ));
    }
    std::fs::write(BASELINE_FILE, contents)
        .unwrap_or_else(|err| panic!("failed to write {BASELINE_FILE}: {err}"));
}
