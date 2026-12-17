//! Resource budget regression tests for the main PurchaseManager entry
//! points. See `soroban/BUDGET_REGRESSION.md`.
//!
//! The registry and asset are the mock contracts from the parent test
//! module, so the figures track PurchaseManager's own logic plus the cost of
//! its cross-contract calls, not the real registry or token code.

use super::budget_support::{assert_within_budget, measure};
use super::*;
use soroban_sdk::testutils::Address as _;

struct PurchaseFixture<'a> {
    client: PurchaseManagerClient<'a>,
    admin: Address,
    buyer: Address,
    asset: Address,
    material_id: BytesN<32>,
}

/// Initialised contract with one active, single-quote material and an
/// allowed asset, ready for a purchase.
fn purchase_fixture(env: &Env) -> PurchaseFixture<'_> {
    env.mock_all_auths();

    let admin = Address::generate(env);
    let registry = env.register(MockRegistry, ());
    let treasury = Address::generate(env);
    let buyer = Address::generate(env);
    let creator = Address::generate(env);
    let collaborator = Address::generate(env);
    let asset = env.register(MockAsset, ());

    let material_id = bytes32(env, 1);
    let material = MaterialRecord {
        material_id: material_id.clone(),
        creator: creator.clone(),
        paused: false,
        status: MaterialStatus::Active,
        quotes: vec![
            env,
            AssetQuote {
                asset: asset.clone(),
                amount: 1_000_000,
            },
        ],
        payout_shares: create_payout_shares_for(env, &creator, 8_000, &collaborator, 2_000),
    };
    MockRegistryClient::new(env, &registry).set_material(&material_id, &material);

    let (_, client) = install_and_init_contract(env, &admin, &registry, &treasury, 500);
    client.set_asset_allowed(&admin, &asset, &AssetKind::Token, &true);

    PurchaseFixture {
        client,
        admin,
        buyer,
        asset,
        material_id,
    }
}

#[test]
fn budget_purchase() {
    let env = Env::default();
    let fixture = purchase_fixture(&env);
    let transaction_id = sample_transaction_id(&env);

    let (_, cost) = measure(&env, || {
        fixture.client.purchase(
            &fixture.buyer,
            &fixture.material_id,
            &fixture.asset,
            &1_000_000,
            &1,
            &transaction_id,
        )
    });

    assert_within_budget("purchase_manager.purchase", cost);
}

#[test]
fn budget_refund_purchase() {
    let env = Env::default();
    let fixture = purchase_fixture(&env);
    let purchase_id = fixture.client.purchase(
        &fixture.buyer,
        &fixture.material_id,
        &fixture.asset,
        &1_000_000,
        &1,
        &sample_transaction_id(&env),
    );

    let (_, cost) = measure(&env, || {
        fixture.client.refund_purchase(&fixture.admin, &purchase_id)
    });

    assert!(fixture.client.is_refunded(&purchase_id));
    assert_within_budget("purchase_manager.refund_purchase", cost);
}
