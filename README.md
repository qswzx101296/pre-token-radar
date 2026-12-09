# Pre-Token Radar

![make.fun](https://make.fun/badge/token-radar-01.svg)
![rank](https://make.fun/badge/token-radar-01/qswzx101296/pre-token-radar/rank.svg)
![reward](https://make.fun/badge/token-radar-01/qswzx101296/pre-token-radar/reward.svg)

Entry for the make.fun bounty
[Build the best token launch radar](https://make.fun/c/token-radar-01):
a program that reads a sealed DefiLlama snapshot, finds the protocols
that record no token yet, ranks them by what a launch would be worth,
and writes a web dashboard with a farm plan for each one.

## The model (radar-3)

Implied value comes only from the snapshot's own figures:

```
implied = TVL × peer multiple × growth × maturity × chain reach
```

- **Peer multiple** — the market's own price for a token like this one:
  the median market-cap-to-TVL ratio of live-token protocols in the same
  category (winsorised, shrunk toward the global median when a category
  has few peers). Protocols whose token already trades are evidence,
  never ranked. Every price also carries the band its peer evidence
  supports: the same product at the peers' 25th and 75th percentile
  multiples, so a tight ranking and a wide-open one read differently.
- **Growth** — the 7-day TVL change through a tanh curve, so momentum
  counts and freak spikes cannot run away with the price.
- **Maturity** — how long the protocol has run with no token recorded.
- **Chain reach** — +3% per extra chain, capped at six.

The board covers all 40 watchlist protocols and adds the strongest
pre-token protocols below the $50M floor, flagging early signals
(fast-growing, newly tracked, near the floor; the strip shows one per
category). Every row carries a seven-step farm plan derived from its
category, chains, TVL and age, each step with a cost and a time. Pin
any two or three rows to compare them side by side on the model's own
terms: price, peer range, multipliers, confidence and farm entry cost.

## Layout

- `main.ts` — entrypoint: reads `/input/snapshot.json`, writes
  `/output/board.json`, `/output/data.js`, copies `dashboard/` and
  `screenshots/`, writes `/output/dossier.json`
- `lib/model.ts` — the radar-2 model, peer table, board builder, farm
  playbooks and the gate self-check
- `dashboard/` — static page (no network): sortable, filterable board,
  per-protocol detail view with model breakdown and farm plan,
  methodology and peer-evidence tables
- `vendor/makefun-board.ts` — the kit's dossier library, byte for byte
- `screenshots/` — the board, a detail view and a filtered view

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22.18 or later, standard library only. Serve `out/` with any
static file server and open `dashboard/index.html`.

## License

MIT, see `LICENSE`.
