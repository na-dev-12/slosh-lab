# Slosh Lab

I came across posts on X about coffee slosh, so I wanted to try my own spin and find out whether a wider mug spills more. In my model it does, when every mug has the same room below the rim. A 107 mm mug spilled on 109 of 120 simulated walks. A 60 mm mug spilled on 10.

Slosh Lab carries round mugs of different widths across the same 120 simulated walks and counts the walks where the coffee passes the rim, in the browser or from the command line. It is a toy model for curious people, not a way to choose a mug.

![Two mugs on the same walk in the app](docs/slosh-lab.png)

## Install

```bash
git clone https://github.com/na-dev-12/slosh-lab.git
cd slosh-lab
npm install
```

CI uses Node 22.

## Run it

```bash
npm run cli -- --diameters 60,80,107
```

```text
Slosh Lab: Black Coffee (damping 0.055), 300 ml, mode equal-gap, seed 300120
Diameter | Fill depth | Rim gap | Slosh rate | Spills / 120
---------+------------+---------+------------+-------------
   60 mm |   106.1 mm | 10.0 mm |   3.942 Hz |  10 / 120 (8.3%)
   80 mm |    59.7 mm | 10.0 mm |   3.386 Hz |  90 / 120 (75.0%)
  107 mm |    33.4 mm | 10.0 mm |   2.651 Hz | 109 / 120 (90.8%)
```

Every mug holds 300 ml with 10 mm of room below the rim. The slosh rate is how many times a second the coffee rocks from side to side. `npm run dev` serves the app, and `npm run cli -- --help` lists the options.

## Why the wide mug loses

Tilt the coffee by the same angle and it climbs higher up the wall of a wider mug, so the same 10 mm runs out sooner. An earlier version of this README credited the narrow mug's faster slosh rate, so I swapped the rates. The 107 mm mug with the 60 mm rate still spilled on 110 of 120 walks. The 60 mm mug with the 107 mm rate spilled on none.

The slosh rate shows up once every mug is allowed the same tilt: `--mode equal-tilt` gives each mug room in proportion to its width. Then the 77 mm mug is worst at 94 of 120, and the 107 mm mug drops to 17. Coffee in a 77 mm mug rocks 3.46 times a second, and part of the hand's motion comes at twice the step rate, mostly 3.0 to 3.7 times a second.

`--seeds 100` reruns on 100 seeds in a row. The default seed is kind to the narrow mug: across 100 seeds it spilled on 9 to 29 walks, against 101 to 118 for the 107 mm mug, which lost on every seed. Under equal tilt the 77 mm median is 79, not 94.

Make every mug the same height instead, 118 mm inside (`--mode fixed-height`), and the wide mugs have so much room that only the 60 mm mug spills, on 3 of 120 walks.

## What it models

An upright round mug, 50 to 120 mm wide, and the coffee's first slosh mode only: the surface tilts and rocks from side to side.

## What it does not model

The walks are generated, not recorded from people, and the hand strength and damping numbers are presets, not measurements. The model is linear and stops at the first spill, with no breaking waves and no wrist steadying the mug. For real fluid dynamics use [OpenFOAM](https://github.com/OpenFOAM/OpenFOAM-dev), which ships sloshing tank tutorials. Slosh Lab is one equation per mug.

## Tests

```bash
npm test
npm run verify:physics
npm run verify:plant-error
```

`verify:physics` runs 15 checks on the engine. `verify:plant-error` plants 17 bugs in a copy of the engine, one at a time, and a check catches each. `npm run test:e2e` drives the built app in a browser: see [docs/usage.md](docs/usage.md).

## Credits

- Posts on X about coffee slosh: the idea.
- Mayer and Krechetnikov, [Walking with coffee: Why does it spill?](https://doi.org/10.1103/PhysRevE.85.046117) (2012): the slosh rate formula.
- Sauret, Boulogne, Cappello, Dressaire and Stone, [Damping of liquid sloshing by foams](https://doi.org/10.1063/1.4907048) (2015): foam damps sloshing in a rectangular tank. The damping presets here are not from it.
- Abramson, [NASA SP-106](https://archive.org/details/NASA_NTRS_Archive_19670006555) (1966), and Ibrahim, Liquid Sloshing Dynamics (2005): how much of a push goes into the first slosh mode.

More: [the equations](docs/physics.md), and [the app, options and CSV columns](docs/usage.md).

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

If you find a mistake, open an issue.
