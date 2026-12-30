# Changelog

All notable changes to **`Topo_Logic`** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.6.12-alpha] - 2026-12-30 — Phase 4.6.10: Formal V&V Suite, Guided Templates & Batch CLI/API (Phase 4.6 Complete)

### Added
- **Formal V&V Benchmark Suite & Maturity Badges (`vv_benchmarks.py`, `VvReportModal.tsx`, `tests/benchmarks/test_vv_suite.py`)**: Automated analytical benchmark suite covering axial/cantilever reaction equilibrium, Euler-Bernoulli modal frequency ($f_1$), Euler column buckling ($\lambda_{\text{cr}}$), TopOpt cone filter adjoint FD check, Kirsch $K_t$, Lamé thick cylinder, and Saint-Venant torsion references, plus `Verified` / `Experimental` maturity badges surfaced in UI and API.
- **Guided Engineering Templates (`templates.py`, `Step1ModelMaterial.tsx`)**: 4 pure-NumPy/Trimesh watertight STL parametric templates (`bracket_3dprint`, `torsion_shaft`, `slender_column`, `bolted_plate`) instantiable in 1 click.
- **Reproducible Batch Runner & CLI (`batch_runner.py`, `routers/vv.py`, `cli/main.py`)**: Added `GET /api/v1/vv/benchmarks`, `GET /api/v1/templates`, `POST /api/v1/projects/{id}/templates/{tid}`, `POST /api/v1/batch/execute`, and CLI commands `topo-logic vv [--json]` and `topo-logic batch <spec.json> [--output <report.json>]`.

## [0.6.11-alpha] - 2026-12-30 — Phase 4.6.9: Parametric Sweeps, Tornado Sensitivity & Pareto Explorer

### Added
- **Parametric Sweep & Pareto Engine (`parametric.py`, `domain/results.py`)**: Bounded multi-parameter sweeps (infill %, load scale, load angle, material comparison), exact non-dominated Pareto sorting across mass, compliance, displacement, stress & estimated cost (`$`), and ranked One-At-a-Time Tornado sensitivity items.
- **API & Recharts UI (`routers/studies.py`, `ParametricParetoPanel.tsx`)**: Added `POST /projects/{id}/studies/parametric-sweep`, interactive Recharts Tornado BarChart, and Pareto Frontier ScatterChart highlighting non-dominated designs.

## [0.6.10-alpha] - 2026-12-30 — Phase 4.6.8: TopOpt Manufacturing Constraints & Mandatory Re-Validation

### Added
- **Manufacturing Constraints (`manufacturing.py`, `simp_engine.py`, `Step4CalculateResults.tsx`)**: Exact X/Y/Z mirror symmetry planes, minimum member thickness filter-radius scaling, Langelaar-style 45° 3D-print overhang support projection, and CNC/mold draw-direction monotonicity on structured `H8` voxel grids.
- **P-Norm vs. True Peak & Re-Validation Gate (`run_topopt.py`, `routers/studies.py`)**: Separated `pnorm_stress_value` from `true_peak_von_mises` on `TopOptResultSummary`, added `POST /jobs/{id}/topopt-revalidate`, and enforced `pending` / `verified` / `failed` UI status badges.

## [0.6.9-alpha] - 2026-12-30 — Phase 4.6.7: High-Cycle Fatigue Analysis (S-N Life & Palmgren-Miner)

### Added
- **Basquin S-N Fatigue Engine (`fatigue.py`, `domain/study.py`, `domain/results.py`)**: Multi-block cyclic spectrum evaluation ($R=0$, $R=-1$, custom $R$), Goodman/Gerber/Soderberg mean-stress corrections, surface-finish & FDM anisotropy knock-down factors, Palmgren-Miner cumulative damage, and explicit engineering assumptions.
- **API & 3D Fatigue Contours (`routers/studies.py`, `FatigueAnalysisCard.tsx`, `VtkResultsViewport.tsx`)**: Added `POST /jobs/{id}/fatigue`, `GET /fatigue/{key}/field/{field}`, KPI badges, and 3D `fatigue_log10_life` / `fatigue_safety_factor` colormap overlays.

## [0.6.8-alpha] - 2026-12-30 — Phase 4.6.6: Modal Analysis (Vibrations) & Linear Euler Buckling

### Added
- **3D Modal Analysis (`modal_buckling.py`, `ModalBucklingCard.tsx`)**: Lumped & consistent mass matrix assembly (`H8`, `HEX20`, `C3D4`, `C3D10`), generalized Lanczos/dense eigenvalue solver returning natural frequencies (Hz), effective mass participation fractions (`X/Y/Z`), and unit-peak mode-shape `.npz` artifacts.
- **Linear Euler Buckling (`modal_buckling.py`)**: Vectorized geometric stiffness matrix $\mathbf{K}_\sigma$ from static preload Cauchy stresses yielding critical load factors $\lambda_{\text{cr}}$ and instability mode shapes.
- **API & 3D Harmonic Animation (`routers/studies.py`, `VtkResultsViewport.tsx`)**: Added `/studies/modal`, `/studies/buckling`, `/mode-shapes/{key}/mode/{i}`, and live sinusoidal mode-shape animation in VTK.js.

## [0.6.7-alpha] - 2026-12-30 — Phase 4.6.5: Scientific Post-Processing, Structural Reactions, Synced Compare & `.topologic.zip`

### Added
- **Scientific Stress/Strain Fields (`postprocess.py`, `vtk_xml.py`, `ViewportHost.tsx`)**: Added principal stresses ($\sigma_1 \ge \sigma_2 \ge \sigma_3$), Tresca max shear, equivalent strain ($\varepsilon_{\text{eq}}$), unaveraged element-peak Von Mises stress, field histogram endpoint, and `A → B` path-plot sampling with Recharts (`ScientificPostCard.tsx`).
- **Structural Reactions `Rx..Mz` & Static Equilibrium Validation (`reactions.py`, `ReactionsTableCard.tsx`, `LoadGlyphs3D.tsx`)**: Unique DOF-partitioned nodal reaction recovery per support and support set, global + local coordinate-frame projections, `Passed`/`Warning`/`Failed` static equilibrium residuals & diagnostics, 3D reaction force arrows & moment rings, click-to-locate support, CSV export (`/reactions.csv`), and **5 automated verification benchmarks**.
- **Synchronized Compare, HTML Report & `.topologic.zip` (`project_bundle.py`, `ProjectSelector.tsx`, `ExportToolbar.tsx`)**: Dual-job synchronized Split Compare with unified locked color scale, self-contained printable HTML engineering report (`/report.html`), and portable `.topologic.zip` project save/load endpoints.

## [0.6.6-alpha] - 2026-12-30 — Phase 4.6.4: Advanced Boundary Conditions, Support Sets, Symmetry & Gravity

### Added
- **Advanced Supports, Local Frames & Vertex Picking (`boundary.py`, `boundary_conditions.py`, `R3fSetupViewport.tsx`, `Step2FixedFaces.tsx`)**: Added `SupportType.ROLLER`, `SupportType.SYMMETRY` ($u_n = 0$ free tangential slip), `SupportType.PINNED`, `PointProximitySelector` (vertex/point 3D picking with CAD coordinate transform), `LocalCoordinateFrame`, and `support_set_name` grouping.
- **Gravity / Self-Weight & Load Combinations (`boundary.py`, `static_fem_solver.py`, `Step3AppliedLoads.tsx`, `StudyBuilderPanel.tsx`)**: Added volumetric `GravityLoad` conserving total weight $\rho V \mathbf{a}$ and exact linear superposition `LoadCombination` evaluation across static FEM studies.

## [0.6.5-alpha] - 2026-12-30 — Phase 4.6.3: Custom Material Editor, Expanded Library & FDM Orthotropy

### Added
- **Expanded 12-Material Library & Metadata (`materials.py`, `GET /api/v1/materials`)**: Added `ABS`, `ASA`, `Nylon PA12`, `PETG-CF`, `Tough Resin (SLA)`, `Stainless 304`, and `Aluminum 7075-T6` alongside enriched `provenance`, `cost_per_kg`, `fatigue_endurance_limit`, and `fatigue_basquin_slope`.
- **Transversely Isotropic FDM Orthotropy & Per-Region Overrides (`elasticity.py`, `postprocess.py`, `static_fem_solver.py`)**: Implemented SPD 6×6 transversely isotropic constitutive matrix (`X`/`Y`/`Z` layer stacking), conservative inter-layer safety factor, and optional `region_materials` stiffness overrides.
- **Custom Material Editor UI (`MaterialEditorCard.tsx`)**: Added create/edit/save/validate custom materials library (`localStorage`), JSON import/export, and FDM orthotropy toggles in both Simple and Advanced modes.

## [0.6.4-alpha] - 2026-12-30 — Phase 4.6.2: Local Mesh Refinement, 3D Quality Map & Convergence Studies

### Added
- **Local Mesh Refinement Fields (`gmsh_cli_mesher.py`, `MeshingPanel.tsx`)**: Added `LocalRefinementZone` (`sphere`, `face_region`, `curvature_features`) emitting Gmsh `Distance`/`Threshold`/`Min` background fields and `MeshSizeFromCurvature` directives (`Point(100000+)` tag range), plus `GET /api/v1/projects/{id}/geometries/{gid}/mesh-estimate` surfaced in Simple Mode.
- **3D Mesh Quality Map & Histograms (`diagnostics.py`, `vtk_xml.py`, `MeshQualityCard.tsx`, `ViewportHost.tsx`)**: Added per-element and nodal-projected `scaled_jacobian`, `aspect_ratio`, and `element_size` arrays, `GET /api/v1/meshes/{id}/quality` (percentiles + histograms + poor element count), `GET /api/v1/meshes/{id}/quality.vtp`, and interactive VTK.js 3D quality overlay toggle with Recharts histograms.
- **1-Click Mesh Convergence Studies (`run_mesh_convergence.py`, `POST /studies/fem/convergence`, `MeshConvergencePanel.tsx`)**: Sequentially solves Coarse → Medium → Fine levels, computes relative displacement/energy/stress changes, plots convergence vs. DOFs in Recharts, and flags suspected mesh-dependent stress singularities.

## [0.6.3-alpha] - 2026-12-30 — Phase 4.6.1: Numerical Reliability, Pre-Flight Diagnostics, H8 B-bar & HEX20

### Added
- **SVD Rigid-Body Mechanism Detector & Pre-Flight Diagnostics (`diagnostics.py`, `POST /studies/fem/preflight`)**:
  - Connected-component graph check + scaled SVD rank audit over the 6 rigid-body modes per component (catching collinear supports and floating islands before stiffness assembly).
  - Pre-Flight report checking mesh Scaled Jacobian, aspect ratio, unit scale, near-incompressible locking (`ν > 0.45`), non-zero loads, rigid-body stability, DOF count, estimated RAM, and recommended solver (`direct_splu` vs `pcg_pyamg`), surfaced in the Wizard (`preflight-btn` / `preflight-panel`).
- **Anti-Locking `H8` B-Bar & Quadratic `HEX20` (`C3D20`) Formulations (`elasticity.py`, `voxel_mesher.py`, `postprocess.py`, `boundary_conditions.py`, `vtk_xml.py`)**:
  - Selective-dilatation **`H8` B-bar** formulation enabled by default (`H8Formulation.B_BAR` / `STANDARD`), eliminating volumetric locking in bending and near-incompressible parts.
  - Pure-NumPy 20-node Serendipity **`HEX20`** mesher (canonical VTK cell type `25` / Abaqus `C3D20`), $3\times 3\times 3$ Gauss stiffness integration, consistent `Q8` face tractions (`-1/12` corners / `+1/3` midsides), and $2\times 2\times 2$ Gauss nodal stress recovery.
- **Solver Telemetry & Reproducibility (`linear_solvers.py`, `static_fem_solver.py`, UI)**:
  - Persists and renders `SolverTelemetry` (`solver_used`, `element_type`, `h8_formulation`, `free_dofs`, `iterations`, `relative_residual`, `condition_estimate`, `solve_time_ms`, and `engine_version`) in `GET /jobs/{id}/fem-summary`, Wizard collapsible panel, and Advanced Mode FEM Summary.

## [0.6.2-alpha] - 2026-11-30 — Structural Reactions & Equilibrium Validation Added to Phase 4.6 Plan

### Added
- **Phase 4.6 Roadmap Expansion (`ROADMAP.md` & `README.md`)**: Incorporated the 6-module **Structural Reaction Force & Moment Recovery (`Rx..Mz`, global/local frames, prescribed displacements), Reaction Results Table (3D locate & CSV export), Static Equilibrium Validation (`Passed` / `Warning` / `Failed` tolerances & diagnostics), 3D Reaction Force/Moment Glyphs, Multi-Support Sets & Load Combinations, and 5 Automated Reaction Benchmarks** (Cantilever, Simply Supported Beam, Axially Loaded Bar, Symmetric Plate, Multiple Loadcases) into Phases `4.6.4`, `4.6.5`, and `4.6.10`.

## [0.6.1-alpha] - 2026-11-29 — Phase 4.6 (10 Sub-Phases) Roadmap & README Update

### Added
- **Phase 4.6 Roadmap (`ROADMAP.md` & `README.md`)**: Integrated the audited 10-sub-phase **Phase 4.6** plan (`4.6.1` Numerical Reliability/`H8` B-bar/`HEX20` through `4.6.10` Formal V&V Benchmarks, Templates & Batch CLI/API; zero AI assistants; clean ephemeral startup preserved with explicit `.topologic.zip` support) inside the 5-phase project roadmap.

## [0.6.0-alpha] - 2026-11-29 — FDM Infill Physics, 3D Ruler, Real 1× Animation, Full Face Coverage & Official Logo

### Added
- **3D-Print Infill Density (5%–100%), Wall Perimeters & Weight Homogenization (`infillModel.ts`, `materials.py`)**:
  - Live printed weight estimator (`g`/`kg`), pattern selection (`Gyroid`, `Grid`, `Honeycomb`), outer perimeter shell fraction (`0–2.0 mm` with 3D overlap shrinkage), bending-dominated Gibson-Ashby cellular scaling, and 3D Hashin-Shtrikman shell+core homogenization passed directly to FEM & TopOpt.
- **Scale Bars & Interactive 2-Point 3D Ruler (`ScaleBarOverlay.tsx`, `ViewportHost.tsx`)**:
  - Camera-calibrated HUD scale bars + live part dimensions in R3F Setup and VTK Results, Real `1×` deformed bounding dimensions, enriched nodal probe (`|u|`, `σ_vM`, `SF`), and a 2-point 3D ruler (`Medir (2 pts)`) reporting `d₀`, real deformed `d₁`, `Δd`, and `|Δu|`.
- **Real `1×` Deformation Animation Slider, Counter-Torsion (*Estrujar*), Wireframe Switch & Accessibility HelpTips**:
  - Added `Real (1×)` left stop + smooth exaggeration slider in FEM results, soft-spring rigid-body mode projection for opposing-torque counter-torsion (*Estrujar*), result wireframe toggle, beginner-friendly `?` (`HelpTip`) tooltips across setup, results, alerts, and safety factors (`SF`), plus plastic yield warning (`SF < 1`).
- **Official `Topo_Logic` Logo & App Branding**:
  - Integrated the official transparent-corner `Topo_Logic` icon (`frontend/public/logo.png`, `favicon.png`, `docs/assets/topo_logic_logo.png`) across header, browser tab, and `README.md`.

### Fixed
- **100% Face-Patch Coverage & Planar Isolation (`floodFillPicker.ts`, `boundary_conditions.py`)**:
  - Replaced integer stride tail-truncation with fractional uniform sampling across `[0..N-1]`, up to `1024` samples, triangle vertex/midpoint barycentric subdivision for large faces, and coplanar plane-distance + normal filtering so 100% of nodes on selected faces are captured without sidewall leakage.
- **Stale Mesh Guard & Glare-Free 3D Glyphs**:
  - Added `activeGeometryId` staleness checks in `Step1ModelMaterial.tsx`, strict mesh-geometry pairing in `Step4CalculateResults.tsx` and `StudyBuilderPanel.tsx`, and thinner translucent 3D force/torque guide lines in `LoadGlyphs3D.tsx`.

## [0.5.0-alpha] - 2026-11-29 — Phase 4.5: Simple/Advanced UX, Section Band, Fast TopOpt & Clean Sessions

### Added
- **Pure Domain & FEM Engine (`TorqueLoad`, `SurfacePatchSelector`, `MeshQuality`, `SectionBandConfig`)**:
  - Added `SurfacePatchSelector` (`scipy.spatial.cKDTree` projection from smooth CAD surface samples onto `C3D10`, `C3D4`, and `H8` meshes) and `TorqueLoad` (pure area-weighted tangential torsional couple with zero net force).
  - Added `SectionBandConfig` (`BandAxis` X/Y/Z, `plane1_coord`, `plane2_coord`) allowing 2-plane banded isolation in FEM (clamped lower cap, stiffened rigid upper cap, deformable interior band) and outside-band solid protection in TopOpt.
  - Added scale-invariant `recommend_element_size` (`coarse`, `medium`, `fine`, `ultra` based on $2V/A$ characteristic thickness, supporting millimeter and meter parts cleanly).
  - Vectorized `C3D4` and `C3D10` stiffness assembly and nodal stress recovery in NumPy (`elasticity.py`, `postprocess.py`).
- **Dual Meshing & Standalone Gmsh Discovery**:
  - Upgraded `GmshCliMesher` (`discover_gmsh_executable`, primary `ClassifySurfaces` + `Mesh.HighOrderOptimize = 1` with discrete fallback, STL binary header sanitizer, vectorized MSH2 parser & boundary extractor) for fast conformal `C3D10` FEM meshes while preserving strict MIT core licensing.
  - Upgraded `VoxelH8Mesher` with `2×2×2` supersampling for thin walls and 6-connectivity island filtering (`scipy.ndimage.label`).
- **API Capability Discovery, One-Click Re-Validation & Ephemeral Sessions**:
  - `GET /api/v1/health` exposes `gmsh_available` and `supported_elements`.
  - `POST /api/v1/projects/{id}/meshes` accepts optional `quality` preset and returns `volume_fidelity_percent`.
  - `POST /api/v1/jobs/{id}/promote-to-geometry` promotes a TopOpt reconstructed STL into an active geometry asset for 1-click post-optimization FEM validation.
  - `topo-logic serve` now starts clean by clearing stale SQLite DB/WAL/SHM and `artifacts/` on launch (opt-in `--persist-data` flag to retain previous data).
- **Total Frontend UX Redesign (`Simple Mode` Default + `Advanced Mode`)**:
  - 4-step **Simple Wizard** (`Part & Material -> Fixed Faces -> Loads & Torque -> Results`) with quality preset buttons, 1-click hover-preview face picking, Compression / Tension / Shear / Torque (`kg`, `N`, `kN`, `MPa`, `N·m`, `kg·cm`, `N·mm`), `Flip direction` toggle, 3D arrow/torque-ring glyphs (`LoadGlyphs3D`), 2-plane `BandSectionCard` + translucent 3D section planes, safety-factor traffic-light card, **"Restablecer pieza original"** reset action, and `Modo Simple` / `Modo Avanzado` switch.
  - **Rodrigues Rotational Torsion Warp** (`applyDisplacementWarp`) eliminating linear radial cone expansion under large torsion twist angles, plus large-displacement (`>5%`) linear-FEM warning.

### Changed / Improved
- **5–10× Faster 3D SIMP Topology Optimization**: Lowered 3D `AUTO` linear solver threshold (`linear_solvers.py`, `simp_engine.py`) to `4,500` DOFs using warm-started `pyamg` PCG (`rtol=1e-5` with direct LU fallback) and precomputed COO stiffness sparsity indices; added `preserve_boundary_regions=True` and floating island cleanup.
- **Clean Empty Session Startup & History Removal**: Removed preloaded auto-selection of stale geometries/meshes, removed saved simulation job history and cross-job comparison UI (`SimulationCompare`), and ensured every fresh session or browser reload starts cleanly with an empty 3D viewport (`empty-viewport-hint`).

### Fixed
- **CAD Shading & VTK.js Stability**: Added `applyCadCreaseNormals` (`toCreasedNormals` 35°) with studio lighting & `<Edges>`, fixed VTK.js tab-switch remount disappearance (`marchingCubes.update()`, `setInputData`, `requestAnimationFrame`), kept ghost wireframe immutable, defaulted deformation display to `1×` physical scale (with optional `Exagerar deformación` switch), and fixed WebSocket progress bar stalling via monotonic FEM/TopOpt progress reporting and `useJobStream` stability.

## [0.4.0-alpha] - 2026-11-19 — Milestone 4: Binary Exchange Formats, Multi-Format CAD & Web Frontend

### Added
- **Pure-MIT Binary Exchange Exporters (`src/topo_logic/infrastructure/exporters/`)**:
  - `vtk_xml.py`: Pure-Python + NumPy + `zlib` VTK XML writers (`export_mesh_surface_vtp`, `export_fem_surface_vtp`, `export_fem_volume_vtu` for `H8`/`C3D4`/`C3D10`, and `export_topopt_densities_vti` with 1-voxel zero halo in Fortran order) compatible with `@kitware/vtk.js` and ParaView.
  - `glb_exporter.py`: Binary glTF 2.0 (`.glb`) exporters for geometry previews and FEM-aligned exterior surfaces.
- **Multi-Format Geometry Importers (`src/topo_logic/infrastructure/mesh/multi_format_importer.py`)**:
  - `TrimeshSurfaceImporter` (`.STL`, `.OBJ`, `.PLY`), `GmshStepImporter` (`.STEP`/`.STP` external CLI subprocess), and `CompositeGeometryImporter`, wired into FastAPI & CLI `topo-logic info`.
- **TopOpt History Persistence & Binary REST Endpoints**:
  - Persisted `mesh_id` and per-iteration `topopt_history.json` (`strain_energy`, `remaining_mass_kg`), CORS `expose_headers` for `X-Topo-*`/`Content-Disposition`, and new endpoints: `/geometries/{id}/preview.glb`, `/meshes/{id}/surface.glb|.vtp`, `/jobs/{id}/fem-results/{lc}.vtp|.vtu`, `/jobs/{id}/topopt-history`, `/jobs/{id}/topopt-densities.vti`, `/jobs/{id}/topopt-results.vtu`, and `/jobs/{id}/reconstructed.glb`.
- **Interactive CAE Web Frontend (`frontend/` managed with `pnpm`)**:
  - React 19 + TypeScript + Vite 7 + Tailwind CSS v4 + shadcn/ui + Lucide (`ES`/`EN`, CAE Dark/Light theme, native `<dialog>` modals).
  - Off-React `SceneResourceRegistry` (LRU eviction + explicit `.dispose()`/`.delete()`, zero heavy TypedArrays/meshes in React/Zustand), BVH dihedral-angle flood-fill picking & BC gizmos in **React Three Fiber / Three.js**, scientific FEM/TopOpt visualization in **VTK.js** (warp, ghost wireframe, XYZ clipping planes, point probe, `vtkImageMarchingCubes`), bidirectional camera sync + Split Compare mode, **TanStack Query** + **Zustand** + WebSocket streaming, and **Recharts** live/historical convergence & simulation comparison drawer.
  - Cross-stack Python -> `@kitware/vtk.js` binary verification (`vtkXmlRoundtrip.test.ts`), engine/UI Vitest suite, and Playwright E2E workflow test.

## [0.3.0-alpha] - 2026-11-19 — Milestone 3: 3D Topology Optimization Engine (SIMP + OC & MIT MMA)

### Added
- **3D SIMP Topology Optimization Engine (`src/topo_logic/infrastructure/topopt/`)**:
  - `filters.py`: Sparse `scipy.spatial.cKDTree` cone density filter (`ConeDensityFilter`), smooth Heaviside projection (`heaviside_project`, `heaviside_derivative`), and unified `CompositeDensityFilter` with exact forward and adjoint chain-rule sensitivities.
  - `oc_optimizer.py`: Optimality Criteria (`oc_update`) with monotone Lagrange-multiplier bisection, move limits, and passive solid/void clamping.
  - `mma_optimizer.py`: Svanberg `MMA2007` primal-dual interior-point subproblem solver (`MmaOptimizer`) adapted strictly from MIT-licensed `pyMOTO` (`Copyright (c) 2023 Arnoud Delissen`) with full copyright preservation.
  - `stress_aggregation.py`: Overflow-safe log-sum-exp relaxed P-norm Von Mises stress evaluation and exact adjoint sensitivity solver (`compute_relaxed_pnorm_stress_and_adjoint`) reusing factorized `K_ff`.
  - `simp_engine.py`: `SimpTopologyOptimizer` supporting multi-loadcase weighted compliance minimization, SIMP penalty & Heaviside continuation, `PASSIVE_SOLID`/`PASSIVE_VOID` `DesignZone` resolution, `OC`/`MMA` optimization, adaptive P-norm stress scaling, `WeightSavingsMetrics` (`kg`, `g`, `%`), and cooperative cancellation.
  - `reconstruction.py`: `WatertightStlReconstructor` with 1-voxel zero-halo padding, bisection isosurface threshold targeting the physical volume fraction, `skimage.measure.marching_cubes`, CAD world coordinate alignment, pure-SciPy volume-preserving Taubin smoothing, `trimesh` watertightness/normal enforcement, and `extract_binary_densities`.
- **Application & FastAPI Endpoints**:
  - Added `ReconstructedSurface` to `application/ports/simulation.py` and implemented `RunTopOptUseCase` (`application/use_cases/run_topopt.py`) managing `OPTIMIZING -> RECONSTRUCTING -> COMPLETED` job states and live `topopt.iteration` WebSocket telemetry.
  - Added schemas (`DesignZoneSchema`, `StressConstraintSchema`, `TopOptStudyCreateRequest`, `WeightSavingsResponse`, `TopOptResultSummaryResponse`) and REST endpoints:
    - `POST /api/v1/projects/{project_id}/studies/topopt`
    - `GET /api/v1/jobs/{job_id}/topopt-summary`
    - `GET /api/v1/jobs/{job_id}/reconstructed-stl`
    - `GET /api/v1/jobs/{job_id}/densities` (packed little-endian `Float32` physical element densities)
- **Verification & Benchmarks**:
  - Finite-difference sensitivity verification for cone/Heaviside filters and P-norm Von Mises adjoints (`tests/unit/test_topopt_components.py`), analytical KKT quadratic verification for `MmaOptimizer`, and bounds/watertight check for `WatertightStlReconstructor`.
  - 3D cantilever OC convergence + watertight `.STL`, MMA stress-constrained + `PASSIVE_SOLID`, and multi-loadcase mirror-symmetry bridge benchmarks (`tests/benchmarks/test_topopt_benchmarks.py`), plus end-to-end API + WebSocket `topopt.iteration` + `.STL` integration test.

## [0.2.0-alpha] - 2026-11-18 — Milestone 2: 3D Linear Static FEM Engine

### Added
- **Volumetric Meshing (`src/topo_logic/infrastructure/mesh/`)**:
  - `VoxelH8Mesher`: 100% MIT pure-NumPy 2D-projected Z-column parity voxelizer generating structured `H8` meshes and outward-oriented boundary `Q4`/triangle surfaces without optional `rtree` dependencies.
  - `GmshCliMesher` & `CompositeVolumetricMesher`: External Gmsh CLI subprocess adapter (`C3D4` / `C3D10` MSH v2.2 parser with canonical quadratic node remapping), preserving strict MIT licensing of core `Topo_Logic`.
- **3D Linear Static Elasticity Engine (`src/topo_logic/infrastructure/fem/`)**:
  - `elasticity.py`: Isotropic Voigt constitutive matrix, vectorized uniform `H8` stiffness assembly (`2x2x2` Gauss), general `H8`, linear `C3D4`, and quadratic `C3D10` (4-point Hammer/Keast quadrature).
  - `boundary_conditions.py`: Client-agnostic `BoundaryRegion` resolution (`PlaneSelector`, `BoundingBoxSelector`, `TriangleSetSelector`, `CadFaceTagSelector`), rigid-body constraint validation, and consistent `Q4`/`T6`/`T3` Neumann force and pressure integration across multiple `LoadCase`s.
  - `linear_solvers.py`: Reusable `scipy.sparse.linalg.splu` Direct solver (`< 80k` DOFs) and `pyamg` Smoothed-Aggregation Preconditioned Conjugate Gradient (`>= 80k` DOFs or explicit `PCG_AMG`).
  - `postprocess.py` & `static_fem_solver.py`: Volume-weighted nodal Cauchy/Von Mises stress recovery, safety factor, global force & moment static equilibrium residual checks, and packed little-endian `Float32` binary field exports.
- **Application, Persistence & API**:
  - `GenerateMeshUseCase`, `RunStaticFemUseCase`, `SqliteMeshRepository` (`meshes` table).
  - Endpoints: `POST/GET /api/v1/projects/{id}/meshes`, `GET /api/v1/meshes/{id}/surface`, `POST /api/v1/projects/{id}/studies/fem`, `GET /api/v1/jobs/{id}/fem-summary`, and `GET /api/v1/jobs/{id}/fields/{load_case_id}`.
- **Verification & Benchmarks**:
  - Exact analytical uniaxial tension patch tests for both `H8` and `C3D10`, Timoshenko cantilever beam deflection benchmark (`< 5%` error), multi-loadcase Direct vs. `pyamg` PCG parity check, hollow-annulus cavity voxelization test, and end-to-end API/binary-buffer integration test.

## [0.1.0-alpha] - 2026-11-18 — Milestone 1: Architecture Foundation & STL Vertical Slice

### Added
- **Clean Hexagonal Architecture (`src/topo_logic/`)**:
  - `domain/`: Pure Python entities and invariants for units/axis conventions, suspicious-scale guards, isotropic materials, mesh diagnostics, client-agnostic `RegionSelector`s (including `CadFaceTagSelector` for Fusion 360), multi-loadcase `FemStudyConfig`, SIMP/OC/MMA + P-norm `TopOptStudyConfig`, unit-consistent `WeightSavingsMetrics` (mass in `g`/`kg` and `%` reduction), and immutable `JobRecord` state machine.
  - `application/`: `Protocol` ports (`GeometryImporterPort`, `MeshRepairPort`, `VolumetricMesherPort`, `FemSolverPort`, `OptimizerPort`, persistence, queue, event bus) and use cases (`ProjectService`, `IngestGeometryUseCase`, `JobService`).
  - `infrastructure/`: Binary/ASCII `.STL` importer & Tier-1 surface repairer (`trimesh`), local filesystem atomic artifact storage, WAL-mode SQLite repositories, thread-safe cancellation tokens, in-memory async event bus, and background job queue.
  - `interfaces/`: FastAPI REST & WebSocket API (`/api/v1/health`, `/api/v1/materials`, `/projects`, `/geometries/upload`, `/geometries/{id}/download`, `/jobs`, `/ws/jobs/{id}`) and `topo-logic` CLI (`info`, `serve`).
- **Documentation & ADRs**:
  - Comprehensive Spanish engineering, architecture, API contract, Fusion 360 integration, and maintenance documentation plus 5 ADRs under `docs/`.
  - `ROADMAP.md` including the Hybrid-API Fusion 360 Add-In plan.
- **Automated Verification Suite (`tests/`)**:
  - AST-based architectural boundary fitness test enforcing Clean Architecture layer rules.
  - Unit tests for domain invariants, unit conversions, and STL repair pipeline.
  - FastAPI integration tests covering project creation, binary/ASCII STL upload, diagnostics, scale warnings, error envelopes, and WebSocket snapshots.
