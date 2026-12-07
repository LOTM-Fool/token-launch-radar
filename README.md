# Token Launch Radar

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/LOTM-Fool/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/LOTM-Fool/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

Which pre-token protocol is worth farming next — and what exactly to do about it?

This entry reads a sealed DefiLlama snapshot (758 protocols, fetched 2026-11-14), ranks the 421 farmable protocols that record no token by an implied launch value, lists the other 193 pre-token protocols (CEX, bridge, liquid-staking products) separately as non-farmable reference, and shows a farm plan for each ranked one on a static, no-network dashboard.

## The value model (peer-median-1)

No protocol name is ever special-cased. One function prices every row:

1. **Peer multiple per category** — the median market-cap/TVL ratio of the live-token protocols in the same category (at least 3 peers, otherwise the global live median; clamped to 0.05–5).
2. **Base** = TVL × peer multiple.
3. **Growth multiplier** = 1 + clamped 7-day TVL change (−50% to +100%) / 100 × 0.5 (unreported change counts as 0).
4. **Maturity multiplier** ramps 0.8 → 1.3 over the first 1,095 days listed; unknown listing date counts as 1.0.
5. **Implied value** = base × growth × maturity, rounded to whole dollars.

Live-token protocols are kept on a separate tab with their real market caps as the comparison set — never part of the ranking.

## Farm plans

Each row carries 6 steps built from its category, chain, TVL and age only: a setup step, the family's main action (supply/borrow for Lending, liquidity for Dexs/Yield, bridging for Bridge, staking, and so on), a weekly repeat, a hold period, a risk/eligibility check, and a claim-and-log step. Steps name a dollar capital ($50/$100/$150/$250 by TVL), an approximate gas cost per chain, and a duration.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Requires Node 22+. The program is deterministic: two runs write byte-identical output. It writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` (via `vendor/makefun-board.ts`).

## Layout

- `main.ts` — entry program (Node 22, standard library only)
- `lib/model.ts` — peer-median model, farm-plan templates, board builder
- `dashboard/` — static dark "radar" page (`index.html`, `app.css`, `app.js`), no network
- `screenshots/` — board, detail view, filtered view (1440×900)
- `vendor/makefun-board.ts` — make.fun dossier library, as shipped in the kit

## Disclaimer

Implied value is this entry's own claim, not a prediction: it does not say whether or when a token will be issued. A protocol "records no token" in the snapshot; that is the record, not proof it has none. Farm steps are general guidance, not financial advice.
