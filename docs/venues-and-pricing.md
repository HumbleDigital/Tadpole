# Venues and pricing

Tadpole auto-detects each pool's venue from its on-chain account owner program using the typed registry in `src/venues/`. Every adapter validates both the owner program ID and the account discriminator before returning a normalized `PoolState`.

All adapters support SPL Token and Token-2022 base accounts. Mint decimals are fetched from chain and cached. Tadpole reads decimals from SPL Token and Token-2022 mint accounts. If mint decimals cannot be determined, Tadpole emits a `decimalsUnavailable` error event for that pool and no ticks, rather than guessing.

## Supported venue families

| Venue family                   | Adapter ID          | Program ID                                     | Pool type              | Pricing rule                                                                                                                                                                                                   | Liquidity reporting                                   |
| ------------------------------ | ------------------- | ---------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Raydium AMM v4                 | `raydium-amm-v4`    | `675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8` | Constant-product       | Decimal-adjusted quote reserve divided by base reserve, subtracting `need_take_pnl` from vault balances.                                                                                                       | Effective vault reserves in raw integer units.        |
| Raydium CPMM                   | `raydium-cpmm`      | `CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C` | Constant-product       | Decimal-adjusted quote reserve divided by base reserve, subtracting protocol, fund, and creator fees from vault balances.                                                                                      | Effective vault reserves in raw integer units.        |
| Raydium CLMM                   | `raydium-clmm`      | `CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK` | Concentrated-liquidity | Derived from `sqrt_price_x64` (Q64.64 of `sqrt(token_1 / token_0)`), decimal-adjusted.                                                                                                                         | Vault balances reported separately as liquidity.      |
| Raydium LaunchLab              | `raydium-launchlab` | `LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj`  | Launch curve           | Constant-product curve price `(virtual_quote + real_quote) / (virtual_base - real_base)`, decimal-adjusted. Status 1 (Migrate) or 2 (Trade) marks `complete: true`.                                            | Virtual and real curve reserves in raw integer units. |
| Meteora DLMM                   | `meteora-dlmm`      | `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo`  | Concentrated-liquidity | Derived from `(1 + binStep / 10000)^activeId`, decimal-adjusted as token Y per token X.                                                                                                                        | Vault balances reported separately as liquidity.      |
| Meteora DAMM v2                | `meteora-dyn-v2`    | `cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG`  | Concentrated-liquidity | Derived from `sqrt_price` (Q64.64 of `sqrt(token_b / token_a)`), decimal-adjusted.                                                                                                                             | Vault balances reported separately as liquidity.      |
| Meteora dynamic bonding curves | `meteora-curve`     | `dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN`  | Bonding / launch curve | Derived from `VirtualPool.sqrt_price` (Q64.64 of `sqrt(quote / base)`), decimal-adjusted, with quote mint read from `PoolConfig`. `is_migrated` or `migration_progress` past the curve marks `complete: true`. | Curve reserves in raw integer units.                  |
| Pump.fun bonding curves        | `pumpfun`           | `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P`  | Bonding curve          | Decimal-adjusted `virtual_quote_reserves / virtual_token_reserves`. `complete: true` emits `migrated` and stops pricing.                                                                                       | Virtual reserves in raw integer units.                |
| Pump AMM                       | `pump-amm`          | `pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA`  | Constant-product       | Decimal-adjusted effective quote reserve divided by base vault reserve, where effective quote reserve is `quote_vault_amount + virtual_quote_reserves` (`i128`).                                               | Effective vault reserves in raw integer units.        |

## Concentrated-liquidity pricing

For Raydium CLMM, Meteora DAMM v2, and Meteora DLMM, the ratio of total token balances sitting in the pool vaults does not equal the current spot price. Tadpole reads the pool's active price state (square-root price or active bin) for spot price and reports vault balances separately as liquidity.

## Completed bonding curves

When a Pump.fun bonding curve reaches completion, its curve account no longer represents an active market. Tadpole emits a `migrated` event and stops emitting prices for the completed curve account.

## Reserve changes and candles

- `quoteReserveChangeNet` and `quoteReserveChangeAbs` report net and absolute quote-reserve changes over a 60 second window. Both are `null` until Tadpole has observed the pool for the full window.
- The `reserveChange` field of a `PoolTick` reports the change in base and quote reserves since the previous tick. These are changes in reserves, because liquidity additions and removals also change vault balances.
- Tadpole emits separate `candle` events that track the open, high, low, and close prices when a priced tick updates an interval. Candles are built from pool state, not trades, and carry no traded volume.
- `priceImpactCp` estimates the price impact of selling 1 percent of the current base reserve with no fee. The size is rounded down to a whole raw base unit, with a minimum of 1 raw base unit when the base reserve is positive. The value is `(spotPrice - executionPrice) / spotPrice`, where both prices are quote units per base unit. Constant-product venues are Raydium AMM v4 (`raydium-amm-v4` and its alias `raydium-amm`), Raydium CPMM, and Pump AMM. The field is `null` for other venues, when the pool cannot be priced, or when either reserve is not positive.

## Bad or closed pool accounts

If a pool account is closed, cannot be decoded, is owned by an unsupported program, or has unavailable mint decimals, Tadpole emits an `error` event with the corresponding reason. See [error events](troubleshooting.md#error-events). One bad pool does not stop other watched pools.
