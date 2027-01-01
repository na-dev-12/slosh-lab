# Using Slosh Lab

## The app

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5175` in your browser. It runs locally in the browser without a backend or API keys. CI uses Node 22, and the output on these pages is from Node 24.

- 3D view (`src/render/studio.ts`): custom GLSL porcelain shading, a Bessel $J_1(k_{11} r)\cos\theta$ animated free surface, fluid-reactive foam and crema rendering, a drag-to-orbit camera, plus a 2D cross-section view and an automatic fallback when WebGL is not available.
- 48 widths by 120 walks, 5,760 runs (`src/physics/engine.ts`): a deterministic seed (`300120`) pairs identical 8-meter walks across 60 to 107 mm diameters, with 1-click CSV export.
- Resonance tab: plots $f_{11}(D)$ against the step rate of the walks and twice the step rate, beside the amplification curves for Water, Black Coffee, Espresso + Crema, and Latte Foam.
- Controls: coffee volume, rim gap, the three geometry rules (equal rim gap, fixed mug height, equal tilt), step rate, hand motion, surface tension on or off, and a new seed. A red line appears when the coffee is too shallow for the model.
- Command line (`src/cli.ts`): run custom diameter sweeps or export CSVs directly from Node.

The app is built with React, Vite and three.js.

## The command line

```bash
# Compare mug widths with black coffee (the default)
npm run cli -- --diameters 60,70,80,90,104 --fluid coffee --gap 10

# The latte preset across all 48 widths
npm run cli -- --sweep --fluid latte --csv sweep-latte.csv
```

| Option | What it does | Default |
|---|---|---|
| `--diameters 60,80,107` | Inner widths in mm, 50 to 120 | `60,70,80,90,104` |
| `--sweep` | Every width from 60 to 107 mm | off |
| `--csv <path>` | With `--sweep`, write one row per width | none |
| `--fluid <name>` | `coffee`, `water`, `espresso` or `latte` | `coffee` |
| `--mode <name>` | `equal-gap`, `fixed-height` or `equal-tilt` | `equal-gap` |
| `--gap <mm>` | Room between the coffee and the rim | 10 |
| `--volume <ml>` | How much coffee | 300 |
| `--pace <pct>` | Step rate, as a percent of the default | 100 |
| `--strength <pct>` | Hand motion, as a percent of the default | 100 |
| `--seed <int>` | Which set of 120 walks | 300120 |
| `--seeds <n>` | Repeat over n seeds in a row, starting at `--seed`, and print the spread | off |
| `--gravity-only` | Leave surface tension out of the slosh rate | off |
| `-h`, `--help` | Show the help | |

The three modes:

- `equal-gap`: the same room below the rim in every mug.
- `fixed-height`: every mug is 118 mm tall inside, so a wider mug has more room.
- `equal-tilt`: the room grows with the width, so every mug can tilt its coffee by the same angle. `--gap` is the room in an 80 mm mug.

Bad input stops with a message and exit code 1 instead of printing a table:

```text
$ npm run cli -- --gap abc
slosh-lab: --gap must be a number, got 'abc'
Run 'npm run cli -- --help' to see the options.
```

If the coffee is too shallow for the model, the table still prints and a warning follows it:

```text
$ npm run cli -- --diameters 104 --volume 60
Slosh Lab: Black Coffee (damping 0.055), 60 ml, mode equal-gap, seed 300120
Diameter | Fill depth | Rim gap | Slosh rate | Spills / 120
---------+------------+---------+------------+-------------
  104 mm |     7.1 mm | 10.0 mm |   1.473 Hz | 106 / 120 (88.3%)
warning: 104 mm: 7.1 mm of coffee under 10.0 mm of room. On 120 of 120 walks the rise is at least the depth, which would uncover the mug floor. The model does not cover that, so do not trust this count.
```

## CSV columns

`--sweep --csv` writes one row per width:

| Column | Meaning |
|---|---|
| `diameter_mm` | Inner width of the mug |
| `fill_depth_mm` | Depth of the coffee |
| `rim_gap_mm` | Room between the coffee and the rim |
| `inside_height_mm` | Fill depth plus rim gap |
| `f11_Hz` | Slosh rate |
| `bond_number` | $\rho g R^2 / \sigma$, gravity against surface tension |
| `zeta` | Damping of the fluid preset |
| `spills_per_120` | Walks with a spill, out of 120 |
| `spill_pct` | The same as a percent |

The Export CSV button in the app writes one row per width and walk: `diameter_mm`, `walk_id`, `volume_ml`, `rim_gap_mm`, `fluid`, `zeta`, `f11_Hz`, `spill` (1 or 0), `first_spill_s`, `unconstrained_peak_mm` (the highest rise over the whole walk, whether or not it spilled), `spills_per_120`, `step_Hz`, `hand_pct`, `pace_pct` and `seed`.

## Tests

```bash
# Typecheck + unit tests
npm run check
npm test

# 15 checks on the engine
npm run verify:physics

# Plant 17 bugs in a copy of the engine, one at a time, and confirm a check fails for each
npm run verify:plant-error

# Drive the built app in a browser, desktop and phone size
npx playwright install chromium
npm run build
npm run test:e2e
```

CI runs all of these except the browser test.
