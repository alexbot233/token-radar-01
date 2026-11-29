# Sealed snapshot — read only
`snapshot.json` is the frozen DefiLlama extract: every local run and the grader read the same bytes, and `as_of` fixes the UTC day used to measure how long a protocol has gone without a token.
`protocols` holds 758 ten-field rows (slug, name, category, chains, tvl_usd, change_7d, mcap_usd, listed_at, gecko_id, symbol); a null means the source recorded no value, listing date or token.
`watchlist` lists 40 tokenless protocols at or above `floor_usd` ($50M), excluding versioned, wrapped, staked, bridged and exchange products; it is a floor, not a ranking. The snapshot supplies no scores or farm plans, so the entry derives them.
