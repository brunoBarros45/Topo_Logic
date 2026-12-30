# `Topo_Logic` Roadmap

This roadmap tracks the evolution of **`Topo_Logic`** from architectural foundation through full 3D FEM, multi-constraint Topology Optimization, the decoupled Web Frontend, and the **Autodesk Fusion 360 Add-In**.

---

## Phase 0 — Repository & Engineering Foundation ✅ Done
- MIT license setup, contributor guidelines (`CONTRIBUTING.md`), and governance (`CODE_OF_CONDUCT.md`).
- Workspace engineering rules (`AGENTS.md`) and strict MIT/BSD vs. GPL/LGPL license hygiene boundaries.
- Domain-specific engineering skills (`.agents/skills/`) and read-only computational mechanics reference catalog (`references/`).

---

## Phase 1 — Hexagonal Architecture Foundation & `.STL` Vertical Slice ✅ Done
- **Pure Python 3.12+ Domain Layer** (`src/topo_logic/domain/`) with zero external dependencies:
  - Explicit consistent unit systems (`mm_N_MPa`, `m_N_Pa`), `+Z`/`+Y` axis convention, and suspicious-scale guard.
  - Isotropic material models & presets, client-agnostic `RegionSelector` union (`TriangleSetSelector`, `PlaneSelector`, `BoundingBoxSelector`, `CadFaceTagSelector`), multi-loadcase `LoadCase` definitions, OC/MMA + P-norm stress study configurations, `WeightSavingsMetrics` (`g`/`kg` & `%` reduction), and immutable `JobRecord` state machine.
- **Application Ports & Use Cases** (`src/topo_logic/application/`):
  - Strategy & repository `Protocol` boundaries for importers, repairers, meshers, solvers, optimizers, persistence, queues, and event streaming.
  - End-to-end `IngestGeometryUseCase`, `ProjectService`, and `JobService`.
- **Local-First, Cloud-Ready Infrastructure** (`src/topo_logic/infrastructure/`):
  - Binary & ASCII `.STL` validation (`TrimeshStlImporter`) and Tier-1 automated surface audit/repair (`TrimeshSurfaceRepairer`).
  - Atomic local filesystem artifact storage (`LocalFsArtifactStorage`) and WAL-mode SQLite persistence (`SqliteDatabase`).
  - Cooperative cancellation (`ThreadingCancellationToken`), background execution (`LocalJobQueue`), and async WebSocket pub/sub (`InMemoryEventBus`).
- **FastAPI Backend & CLI** (`src/topo_logic/interfaces/`):
  - OpenAPI REST endpoints (`/api/v1/health`, `/api/v1/materials`, `/projects`, `/geometries/upload`, `/geometries/{id}/download`, `/jobs`), WebSocket streaming (`/ws/jobs/{id}`), and `topo-logic` CLI (`info`, `serve`).
- **Maintainability Documentation & Tests**:
  - Spanish architecture, engineering, API contract, Fusion 360 blueprint, maintenance handbook, and 5 ADRs under `docs/`.
  - Automated AST architectural boundary fitness tests, domain unit tests, STL pipeline tests, and API integration tests.

---

## Phase 2 — 3D Linear Static FEM Engine (Multi-Loadcase) ✅ Done
- **Volumetric Meshing**:
  - 100% MIT structured hexahedral **`H8`** voxelizer for watertight `.STL` bodies.
  - Optional **`Gmsh` CLI subprocess adapter** (`VolumetricMesherPort`) for unstructured quadratic **`C3D10`** tetrahedral stress meshes without linking GPL `libgmsh` into the core MIT package.
- **Elasticity Solver & Multi-Loadcase Assembly**:
  - Vectorized sparse stiffness assembly ($\mathbf{K}$), symmetric Dirichlet imposition, and tributary-area consistent Neumann load integration across `LoadCase[]`.
  - Linear solver strategies: SciPy sparse direct solver (< ~80k DOFs) and `pyamg` Preconditioned Conjugate Gradient (> ~80k DOFs).
- **Post-Processing & Binary Fields**:
  - Nodal displacement vectors, Cauchy stress, Von Mises equivalent stress, safety factor, reaction forces, and global static equilibrium verification.
  - Compact `Float32` binary field download endpoints for high-speed WebGL/client visualization.
- **Engineering Benchmarks**:
  - Automated analytical verification suite: 3D uniaxial tension patch test, Euler-Bernoulli / Timoshenko cantilever beam deflection, and static equilibrium residuals ($< 10^{-6} \|\mathbf{F}\|$).

---

## Phase 3 — 3D Topology Optimization Engine (SIMP + OC & MMA + Stress) ✅ Done
- **Formulation & Filtering**:
  - Modified SIMP interpolation ($E_{\min} = 10^{-9} E_0$), multi-loadcase weighted compliance objective, sparse `cKDTree` cone density filter with exact adjoint chain-rule sensitivities, optional Smoothed Heaviside projection, and penalty continuation.
  - Non-design passive solid and passive void domains (`DesignZone`).
- **Optimizers & Stress Constraints**:
  - Optimality Criteria (**OC**) for fast single-volume-constraint compliance minimization.
  - Method of Moving Asymptotes (**MMA2007**, adapted strictly from MIT-licensed `pyMOTO` with preserved attribution) supporting multiple constraints and **P-norm Von Mises stress aggregation** (`StressConstraintConfig`) with adaptive scaling and exact adjoint sensitivities.
- **Live Streaming & Watertight Reconstruction**:
  - Real-time per-iteration WebSocket telemetry (`topopt.iteration`) and packed little-endian `Float32` density binary downloads.
  - 1-voxel zero-halo Marching Cubes (`scikit-image`) isosurface extraction + volume-preserving pure-SciPy Taubin smoothing + watertightness audit exporting `.STL` ready for manufacturing/CAD.
- **Benchmarks**:
  - FD sensitivity verification for filters & P-norm stress adjoint, analytical KKT quadratic verification for MMA, 3D cantilever OC convergence + watertight `.STL`, MMA stress-constrained + `PASSIVE_SOLID`, and multi-loadcase mirror-symmetry bridge benchmarks.

---

## Phase 4 — Multi-Format CAD, Binary Exchange Formats & Decoupled Web Frontend ✅ Done
- **Multi-Format Surface/CAD Importers (`CompositeGeometryImporter`)**:
  - Native MIT `.STL`, `.OBJ`, and `.PLY` ingestion (`TrimeshSurfaceImporter`) plus external `Gmsh` CLI subprocess adapter for `.STEP`/`.STP` (`GmshStepImporter`) preserving strict MIT core licensing.
- **Binary Scientific Exchange Formats (`src/topo_logic/infrastructure/exporters/`)**:
  - Pure-Python MIT compressed VTK XML writers (`.vtp` exterior FEM/surface PolyData for VTK.js, `.vti` 1-voxel zero-halo Fortran ImageData for TopOpt, `.vtu` full volumetric UnstructuredGrid for ParaView) and `.glb` glTF 2.0 previews.
- **Web Frontend (`frontend/` via `pnpm`)**:
  - **React 19 + TypeScript + Vite 7 + Tailwind CSS v4 + shadcn/ui + Lucide** with CAE Dark/Light theme and ES/EN i18n.
  - Off-React `SceneResourceRegistry` (LRU + `.dispose()`/`.delete()`), BVH dihedral flood-fill picking in **React Three Fiber / Three.js**, **VTK.js** scientific post-processing (colapsable XYZ clipping, 60 FPS `Float32` deformation warp + ghost wireframe, point probe, `vtkImageMarchingCubes`), synchronized camera bridge + Split Compare, TanStack Query + Zustand + WebSocket streaming, **Recharts** live/historical convergence + multi-simulation comparison, and **Vitest + RTL + Playwright** verification.

---

## Phase 4.5 — Intuitive UX Redesign, Small-Part Meshing & Torque Loads ✅ Done
- **4-Step Simple Mode (Default) + Advanced Mode Toggle**:
  - Auto-initialized workspace project, hover-preview face selection on smooth CAD geometry (`SurfacePatchSelector`), 1-click **Compression / Tension / Shear / Torque (`TorqueLoad`)** with `kg`/`N`/`kN`/`MPa`/`N·m`/`kg·cm` conversions, live 3D force arrows & circular torque rings (`LoadGlyphs3D`), and safety-factor traffic-light summary.
- **Scale-Invariant Meshing (`Gmsh` Conformal + Improved `H8`)**:
  - `recommend_element_size` ($2V/A$ thickness estimation, 4 quality presets), automatic standalone `Gmsh` CLI discovery + `HighOrderOptimize` for smooth `C3D10` FEM meshes, vectorized `C3D4`/`C3D10` NumPy assembly, and `VoxelH8Mesher` `2×2×2` supersampling + 6-connectivity island cleanup.
- **VTK.js Deformation Fixes**:
  - Independent `vtkPoints` (immutable ghost wireframe), bounding-box-normalized auto visual scale (`Auto` vs `Real 1×`), `resetCameraClippingRange()` updates, and `Z_up` initial camera parity.

---

## Phase 4.6 — Verifiable CAE Platform & Advanced Structural Solvers (10 Sub-Phases) ✅ Done

> **Scope Policy:** Clean ephemeral startup remains default (`--persist-data` opt-in, plus explicit `.topologic.zip` project save/load). **No AI assistants** are included anywhere in `Topo_Logic`. Multi-body nonlinear contact, incremental J2/hyperelastic FEM, transient/PSD dynamics, and thermo-mechanics are deferred to **Phase 6+**.

### Phase 4.6.1 — Numerical Reliability, Pre-Flight Diagnostics & Anti-Locking Formulations ✅ Done
- Algebraic rigid-body nullspace / mechanism detector per connected component (catching collinear supports and floating islands before assembly).
- **Pre-Flight Diagnostic Panel**: dimensional audit, minimum Scaled Jacobian, aspect ratio, DOF/memory estimate, and blocking vs. advisory checks.
- Selective-dilatation **`H8` B-bar** anti-locking formulation, quadratic hexahedral **`HEX20` (`C3D20`)** element with validated Gauss integration, and full solver telemetry (method, iterations, relative residual, condition estimate, reproducible metadata).

### Phase 4.6.2 — Local Mesh Refinement, 3D Quality Map & Convergence Studies ✅ Done
- Local mesh refinement on selected faces, holes/fillets, and spheres of interest via `Gmsh` `Distance` + `Threshold` fields, plus estimated element size in Simple Mode.
- 3D **Mesh Quality Map** (`Scaled Jacobian`, aspect ratio, element size) and quality histogram prior to solving.
- 1-click **Mesh Convergence Study** (Coarse → Medium → Fine) plotting energy/displacement/stress relative error and flagging mesh-dependent stress singularities.

### Phase 4.6.3 — Custom Material Editor, Expanded Library & FDM Orthotropy ✅ Done
- Full UI editor to create, edit, validate, and export/import custom materials with data provenance (*Measured*, *Catalog*, *Estimated*), cost (`$/kg`), and fatigue constants.
- Expanded library (`ABS`, `ASA`, `Nylon PA12`, `PETG-CF`, `Tough Resin`, `Stainless 304`, `Aluminum 7075-T6`).
- Transversely isotropic **FDM Orthotropic Material** model (layer orientation `X`/`Y`/`Z`, in-plane vs. inter-layer $E_\parallel / E_\perp$ and $\sigma_{z,\text{layer}}$) + optional per-region material assignment.

### Phase 4.6.4 — Advanced Boundary Conditions, Support Sets, Symmetry & Gravity ✅ Done
- Additional supports in Simple & Advanced modes: **Roller / Sliding**, **Symmetry Plane ($u_n = 0$)**, **Pinned / Hinge**, and **Prescribed Displacement**, plus **edge and vertex picking**.
- Explicit **Support Sets** grouping constraints on faces/regions with **local support coordinate systems** and consistent handling of non-zero prescribed displacements.
- Volumetric **Gravity / Self-Weight** & linear acceleration loads, plus intuitive multi-loadcase management and **load combinations** across both UI modes.
- Named **Reusable Selection Sets** shared across FEM and TopOpt studies without re-picking in 3D.

### Phase 4.6.5 — Deep Scientific Post-Processing, Structural Reactions, Synchronized Compare & `.topologic.zip` ✅ Done
- **Tensor/Scalar Fields & Scientific Views**: **Principal Stresses ($\sigma_1, \sigma_2, \sigma_3$)**, **Max Shear (Tresca)**, **Equivalent Strain ($\varepsilon_{\text{eq}}$)**, explicit **Gauss-point vs. nodal averaged stress** toggle, **Path Plot (`A → B`)**, and stress/strain **Histogram** in Recharts.
- **Structural Reaction Force & Moment Recovery**:
  - Recover nodal reaction vectors at all restrained DOFs from the solved FEM system (including **prescribed displacements** and multiple boundary conditions).
  - Compute translational reactions ($R_x, R_y, R_z$) and reaction moments ($M_x, M_y, M_z$), integrated per individual support, restrained face/region, and grouped support set, plus total resultants.
  - Transform and display components in both **global and local support coordinate frames**.
- **Reaction Results Table**: per-support and support-set table with full force/moment breakdown, resultants and units, **click-to-locate support in 3D**, and **CSV export**.
- **Static Equilibrium Validation**: vector summation $\sum \mathbf{F}_{\text{ext}} + \sum \mathbf{R} = \mathbf{0}$ in $X, Y, Z$ and moment balance $\sum \mathbf{M}_0 = \mathbf{0}$ about a common reference origin; absolute & relative residuals; configurable tolerances with explicit **`Passed` / `Warning` / `Failed`** validation status and imbalance / BC inconsistency diagnostics.
- **3D Reaction Visualization & Multi-Loadcase Support**: differentiated 3D glyphs for reaction forces and moments at supports, magnitude-proportional scaling, 3D click inspection, visibility toggle, cross-support comparison, and independent reaction results per `LoadCase` and load combination.
- **Acceptance Criterion & Benchmarks (Reactions)**: recovered reactions must satisfy global force & moment equilibrium within documented tolerances, match analytical solutions (*Cantilever Beam*, *Simply Supported Beam*, *Axially Loaded Bar*, *Symmetric Plate*, *Multiple Loadcases*), and remain consistent under mesh refinement.
- **Design Comparator & Packaging**: synchronized 2+ design split compare with **unified locked color scale**, explicit **`.topologic.zip`** save/load project bundle, and **Reproducible Technical Report (printable HTML/PDF + CSV)**.

### Phase 4.6.6 — Modal Analysis (Vibrations) & Linear Buckling Stability ✅ Done
- **3D Modal Analysis ($\mathbf{K}\boldsymbol{\phi} = \omega^2\mathbf{M}\boldsymbol{\phi}$)**: consistent/lumped mass matrix assembly and Lanczos `eigsh` solver returning the first $N$ natural frequencies (Hz), participation factors, and 3D harmonic mode-shape animation.
- **Linear Euler Buckling ($(\mathbf{K} + \lambda\mathbf{K}_\sigma)\boldsymbol{\phi} = \mathbf{0}$)**: geometric stiffness matrix $\mathbf{K}_\sigma$ from static preload yielding critical load factors $\lambda_{\text{cr}}$ and 3D instability modes clearly separated from linear static results.

### Phase 4.6.7 — High-Cycle Fatigue Analysis (S-N Life & Cumulative Damage) ✅ Done
- High-cycle fatigue (**Basquin S-N** + endurance limit) supporting pulsating ($R=0$), reversed ($R=-1$), or arbitrary $R$-ratio cycles and multi-block spectra (**Palmgren-Miner damage rule**).
- Mean-stress corrections (**Goodman**, **Gerber**, **Soderberg**), 3D **Fatigue Life ($\log_{10} N_f$)** and **Fatigue Safety Factor ($n_f$)** contour maps with documented surface-finish and FDM anisotropy assumptions.

### Phase 4.6.8 — Manufacturing Constraints in TopOpt (3D Print & CNC) & Mandatory Re-Validation ✅ Done
- **3D SIMP geometric & process constraints**:
  - **Symmetry planes** (1, 2, or 3 mirror planes).
  - **Minimum member thickness** via robust eroded/dilated projection.
  - **3D-print Overhang angle limit (45°)** along chosen build direction.
  - **Mold draw / CNC tool-access direction** (monotonicity along tool axis).
- Passive solid/void zones in Simple Mode, explicit separation of **P-norm global constraint vs. true local Von Mises peak**, and **Mandatory FEM Re-Validation** gate before marking an optimized part as *Verified*.

### Phase 4.6.9 — Sensitivity Analysis, Parametric Sweeps & Multi-Objective Optimization (Pareto) ✅ Done
- **Parametric & Sensitivity Engine**: automated batch sweeps over infill %, FDM walls, load magnitude/angle, material properties, or band/geometry parameters, producing **Tornado sensitivity charts** and run tables.
- **Multi-Objective Pareto Explorer**: simultaneous trade-off discovery across **Mass (`g`)**, **Compliance / Stiffness**, **Max Displacement**, **Max Stress**, and **Estimated Cost (`$`)**, presenting an interactive **Pareto frontier** of non-dominated alternatives.

### Phase 4.6.10 — Formal V&V Benchmark Suite, Guided Templates & Batch CLI/API ✅ Done
- **Independent Verification & Validation Suite (`tests/benchmarks/` + UI/CLI V&V Report)**: Kirsch plate with hole ($K_t = 3$), Lamé thick cylinder, Saint-Venant torsion, Euler column buckling, Euler-Bernoulli modal beam, **5 automated reaction & equilibrium benchmarks** (Cantilever, Simply Supported Beam, Axially Loaded Bar, Symmetric Plate, Multiple Loadcases), FD sensitivity checks, and visible **`Verified` / `Experimental` maturity badges** per module.
- **Guided Engineering Templates** (3D-printed bracket, torsion shaft, slender column, bolted plate).
- **Reproducible Batch Execution (`topo-logic batch` & REST/JSON)** for scripted studies without any AI layer.

---

## Phase 5 — Autodesk Fusion 360 Add-In & Cloud Infrastructure 📋 Planned
- **Autodesk Fusion 360 Add-In (`integrations/fusion360/`) — Hybrid API Mode**:
  - Thin Python add-in (`adsk.core` / `adsk.fusion`) connecting to either an auto-launched local `topo-logic serve` daemon or a remote `Topo_Logic` server (avoiding dependency clashes inside Fusion's embedded Python).
  - Native B-Rep face selection mapped to `CadFaceTagSelector`, automatic `.STEP`/`.STL` export with unit metadata, embedded HTML Palette for study configuration and live WebSocket iteration monitoring, and direct re-import of reconstructed watertight `.STL` results as a Fusion `MeshBody`.
- **Cloud-Ready Infrastructure Adapters**:
  - Drop-in `ArtifactStoragePort` (S3/MinIO), repository adapters (PostgreSQL), `JobQueuePort` (Celery/Redis workers), and `EventPublisherPort` (Redis Pub/Sub).
- **Additive Manufacturing Extensions**:
  - Optional overhang constraints, symmetry planes, and minimum member thickness controls.
