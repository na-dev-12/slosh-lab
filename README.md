# Slosh Lab

Interactive cylindrical fluid-slosh resonance simulator, 3D WebGL workbench, and reproducible CLI grounded in **Mayer & Krechetnikov (2012)** (*Physical Review E* 85, 046117) and **Sauret et al. (2015)** (*Physics of Fluids* 27, 022103) foam-damping physics. Runs locally in the browser without a backend or API keys. Tests verify the first Bessel root, static-tilt equilibrium via RK4, and time-step convergence at 960 and 1,920 Hz.

## The Physics Question

Why does a wide ceramic coffee mug spill far more often on the walk to your desk than a narrower mug with the same rim clearance—and why does a foamy latte almost never spill?

1. **Walking Harmonics Meet Cylindrical Resonance (Mayer & Krechetnikov, 2012):**
   The first antisymmetric lateral sloshing mode in an upright cylindrical mug of radius $R$ and liquid depth $h = V / (\pi R^2)$ follows the gravity-capillary dispersion relation:

   $$\omega_{11}^2 = \left(g k_{11} + \frac{\sigma}{\rho} k_{11}^3\right) \tanh(k_{11} h), \qquad k_{11} = \frac{\xi_{11}}{R}, \qquad \xi_{11} = 1.8411837813406593$$

   where $\xi_{11}$ is the first positive root of $J_1'(x) = 0$. The $(1,1)$ dynamic mode uses the exact potential-flow modal participation factor $\Gamma_{11} = \frac{2}{\xi_{11}^2 - 1} \approx 0.836835$ (Abramson, 1966) paired with the quasi-static higher-mode planar tilt residual $(1 - \Gamma_{11})(-R a(t)/g)$ so both resonant modal forcing and exact hydrostatic tilt equilibrium $y_\infty = -R a_0 / g$ are satisfied. Everyday mugs ($70\text{–}95\text{ mm}$ inner diameter) oscillate at $f_{11} \approx 3.0\text{–}3.6\text{ Hz}$—squarely inside the **core 10th–90th percentile second harmonic of human walking cadence** ($2 f_{\text{step}} \approx 3.01\text{–}3.69\text{ Hz}$). Narrowing the mug to $60\text{ mm}$ shifts $f_{11}$ upward to $3.94\text{ Hz}$, detuning it above the core stride harmonic band.

2. **Foam Damping (Sauret, Boulogne, Cappello, Dressaire & Stone, 2015):**
   Adding even a thin interfacial layer of espresso crema or milk microfoam introduces viscous wall dissipation that increases the effective damping ratio $\zeta$ from $\approx 0.028$ (water) and $\approx 0.055$ (black coffee) to $\approx 0.11$ (crema) and $\approx 0.18$ (5 mm latte foam), slashing the resonant Bode peak $|H(f_{11})| = 1 / (2\zeta)$ from $17.9\times$ down to $2.8\times$.

3. **Equal Rim Gap vs. Fixed Mug Height:**
   Toggle between **Equal Rim Gap** (isolating pure radius and frequency resonance at constant headspace) and **Fixed Mug Height** (showing how a wider mug holding 300 ml gains extra headspace in real life).

## Features

- **3D WebGL Ceramic & Crema Studio (`src/render/studio.ts`)** — Custom GLSL porcelain shading, exact Bessel $J_1(k_{11} r)\cos\theta$ animated free surface, fluid-reactive foam/crema rendering, drag-to-orbit camera, plus a crisp 2D Bessel cross-section view and automatic WebGL fallback.
- **48-Width × 120-Walk (5,760-Trial) Reproducible Ensemble (`src/physics/engine.ts`)** — Deterministic seed (`300120`) pairing identical 8-meter walking trajectories across 60–107 mm diameters, with 1-click CSV export.
- **Resonance & Bode Lab** — Plots $f_{11}(D)$ overlaid against walking fundamental and second-harmonic bands alongside live Bode amplification curves across Water, Black Coffee, Espresso + Crema, and Latte Foam.
- **Standalone CLI (`src/cli.ts`)** — Run custom diameter sweeps or export CSVs directly from Node.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5175` in your browser.

### CLI Usage

```bash
# Compare real-world mug widths with black coffee (default)
npm run cli -- --diameters 60,70,80,90,104 --fluid coffee --gap 10

# Test Sauret et al. foam damping on a latte across all 48 widths
npm run cli -- --sweep --fluid latte --csv sweep-latte.csv
```

## Analytical Verification & Planted-Error Suite

```bash
# Typecheck + unit tests
npm run check
npm test

# Verify Bessel root J1'(xi_11)=0, static tilt y=-Ra/g via RK4, 960↔1920 Hz convergence & foam law
npm run verify:physics

# Prove the verifier catches 6/6 deliberately planted physics & hygiene bugs
npm run verify:plant-error
```

## Model Scope & Limitations

The solver models linear, small-to-moderate amplitude first-mode sloshing up to spill onset. It intentionally omits nonlinear wave breaking, wrist-tilt compensation, vertical bounce parametric excitation (Faraday waves), and liquid volume loss after the first rim crossing.

## License

Licensed under the **Apache License, Version 2.0**. See [LICENSE](LICENSE) for the full license text and [NOTICE](NOTICE) for attribution requirements under Section 4(d).
