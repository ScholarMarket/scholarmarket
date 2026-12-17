//! Resource budget regression tests for the main MaterialRegistry entry
//! points. See `soroban/BUDGET_REGRESSION.md`.

use super::budget_support::{assert_within_budget, measure};
use super::*;
use soroban_sdk::testutils::Address as _;

/// Registers a first material so `creator` becomes the upgrade-admin, then
/// approves `assets`. From then on the asset allowlist is enforced, which is
/// the steady state every later registration runs in.
fn bootstrap_registry(
    env: &Env,
    client: &MaterialRegistryClient<'_>,
    creator: &Address,
    assets: &[Address],
) {
    let bootstrap_quotes = vec![
        env,
        AssetQuote {
            asset: Address::generate(env),
            amount: 1_000_000,
        },
    ];
    client.register_material(
        creator,
        &metadata_uri(env),
        &bytes32(env, 9),
        &bytes32(env, 10),
        &bootstrap_quotes,
        &default_payout_shares(env),
    );
    for asset in assets {
        client.set_asset_allowed(creator, asset, &AssetKind::Token, &true);
    }
}

fn quotes_for(env: &Env, assets: &[Address], amount: i128) -> Vec<AssetQuote> {
    let mut quotes = Vec::new(env);
    for asset in assets {
        quotes.push_back(AssetQuote {
            asset: asset.clone(),
            amount,
        });
    }
    quotes
}

#[test]
fn budget_register_material() {
    let env = Env::default();
    env.mock_all_auths();
    let (_, client) = install_contract(&env);
    let creator = Address::generate(&env);
    let assets = [Address::generate(&env), Address::generate(&env)];
    bootstrap_registry(&env, &client, &creator, &assets);

    let quotes = quotes_for(&env, &assets, 2_000_000);
    let payout_shares = default_payout_shares(&env);
    let uri = metadata_uri(&env);
    let metadata_hash = bytes32(&env, 1);
    let rights_hash = bytes32(&env, 2);

    let (_, cost) = measure(&env, || {
        client.register_material(
            &creator,
            &uri,
            &metadata_hash,
            &rights_hash,
            &quotes,
            &payout_shares,
        )
    });

    assert_within_budget("material_registry.register_material", cost);
}

#[test]
fn budget_update_sale_terms() {
    let env = Env::default();
    env.mock_all_auths();
    let (_, client) = install_contract(&env);
    let creator = Address::generate(&env);
    let assets = [Address::generate(&env), Address::generate(&env)];
    bootstrap_registry(&env, &client, &creator, &assets);

    let material_id = client.register_material(
        &creator,
        &metadata_uri(&env),
        &bytes32(&env, 1),
        &bytes32(&env, 2),
        &quotes_for(&env, &assets, 2_000_000),
        &default_payout_shares(&env),
    );

    let new_quotes = quotes_for(&env, &assets, 7_500_000);
    let new_payout_shares = replacement_payout_shares(&env);

    let (_, cost) = measure(&env, || {
        client.update_sale_terms(&material_id, &new_quotes, &new_payout_shares)
    });

    assert_within_budget("material_registry.update_sale_terms", cost);
}
