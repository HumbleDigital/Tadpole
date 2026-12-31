# Adding a venue

Tadpole 2.0 replaces the 1.x `idl/manifest.json` file with a typed venue registry under `src/venues/` keyed by each pool account's owner program ID.

## Requirements for a new adapter

Every venue adapter must:

1. Validate the account's owner program ID and its account discriminator before decoding bytes.
2. Decode account data using `@solana/kit` codecs (strict TypeScript ESM), implement `VenueAdapter` from `src/venues/types.ts` (`venue`, `programId`, `decode(input, context)` returning `Promise<VenueResult<PoolDecode>>` where `PoolDecode` contains `state: PoolState`, `complete: boolean`, and `priceQuotePerBase: number | null`), and register the adapter in `DEFAULT_VENUE_ADAPTERS` in `src/venues/registry.ts`.
3. Support both SPL Token and Token-2022 base token accounts.
4. Read and cache mint decimals from chain, and fail explicitly if mint decimals are unknown.
5. Implement the accurate pricing rule for the venue family:
   - Constant-product: decimal-adjusted quote reserve divided by base reserve, accounting for documented fees or virtual reserves where required.
   - Concentrated-liquidity: active on-chain price state (such as square-root price or active bin), with vault balances reported separately as liquidity.
   - Bonding or launch curve: virtual or internal reserves and actual quote mint, plus completion detection if the curve migrates.
6. Include the Apache-2.0 license header (copyright Humble Digital LLC) at the top of every new source file.

## Fixtures and unit tests

Add deterministic unit tests alongside the adapter in `src/venues/<venue>.test.ts` (for example `src/venues/raydiumCpmm.test.ts`), using synthetic account builders and helpers from `src/venues/testkit.ts` (and placing any standalone replay fixtures under `fixtures/`).

Your test suite must cover:

- Both token orientations (base/quote and quote/base).
- Pairs with different mint decimals.
- Wrong owner program rejection.
- Invalid discriminator or truncated account data rejection.
- For concentrated-liquidity venues, a test proving the reported price follows the venue's price state even when the vault balance ratio differs.
- For bonding curves that complete, a test proving the adapter signals migration and stops pricing the completed curve.

## Third-party IDLs and fixtures

If your adapter references a third-party IDL or public account fixture, record its source URL and redistribution terms and update `THIRD_PARTY_NOTICES` at the repository root.

## Manual read-only check

Before opening a pull request, run `tadpole snapshot <pool>` against one live mainnet pool for the new venue and record only the venue name, slot, and pass or fail result in your pull request description. Never commit private RPC URLs or API keys.
