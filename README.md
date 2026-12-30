<p align="center">
  <img src="./docs/assets/topo_logic_logo.png" alt="Topo_Logic Official Logo" width="110" />
</p>

# Topo_Logic

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB.svg)](https://www.python.org/)
[![Architecture: Hexagonal](https://img.shields.io/badge/Architecture-Hexagonal%20%2F%20Clean-2ea44f.svg)](./docs/arquitectura.md)

**`Topo_Logic`** is an open-source (**MIT**) computational mechanics platform for **3D Finite Element Analysis (FEM)** and **3D Topology Optimization**, architected as a decoupled **Python core engine + FastAPI backend** serving multiple clients (a Web 3D CAE Viewport, CLI workflows, and a planned **Autodesk Fusion 360 Add-In**).

> *"Siempre quise tener una herramienta fácil de usar para poder hacer análisis FEM y optimizaciones topológicas de forma fácil y gratis. Hoy la hice realidad. Se acepta feedback o colaboraciones para poder mejorar aún más esta herramienta todo lo que sea posible."*

> **Current Status:** **Active Alpha (`v0.6.6-alpha`)** — **Phase 4.6.4 Complete** (**Roller / Symmetry / Pinned / Prescribed Displacement** supports, Support Sets & Local Coordinate Frames, **Vertex/Point Picking**, **Gravity / Self-Weight** loads, and linear **Load Combinations**), **Phase 4.6.3 Complete** (12-material library, Custom Material Editor, **FDM Orthotropy**, per-region overrides), **Phase 4.6.2 Complete** (Gmsh local refinement, 3D Quality Map, convergence studies), **Phase 4.6.1 Complete** (SVD mechanism detector, Pre-Flight, `H8` B-bar, `HEX20`, telemetry). **Phase 4.6.5** (Deep scientific post-processing, `Rx..Mz` reaction recovery & static equilibrium validation) is next.

---

## Project Progress Tracker

| Phase | Milestone | Status | Summary |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Repository & Engineering Setup | **Done** | MIT license, `AGENTS.md`, engineering skills, read-only mechanics reference catalog |
| **Phase 1** | **Architecture Foundation & `.STL` Vertical Slice** | **Done** | Hexagonal architecture, pure domain (multi-loadcase FEM + OC/MMA stress TopOpt + `WeightSavingsMetrics`), `.STL` diagnostics & Tier-1 repair, SQLite + LocalFS, FastAPI (`/api/v1/materials`, upload/download, WS) + CLI, Spanish `docs/` + ADRs |
| **Phase 2** | **3D Linear Static FEM Engine** | **Done** | Pure-NumPy `H8` Z-column parity voxelizer & optional `Gmsh` CLI `C3D4`/`C3D10` adapter, consistent `Q4`/`T6`/`T3` traction integration, vectorized sparse assembly, Direct (`splu`) & `pyamg` PCG solvers, Von Mises / displacement / safety factor / equilibrium checks, `Float32` binary field endpoints, and analytical benchmarks |
| **Phase 3** | **3D Topology Optimization (SIMP + OC/MMA)** | **Done** | Sparse `cKDTree` cone & Heaviside projection filters, multi-loadcase compliance (`OC`), MIT `pyMOTO`-adapted `MMA` + relaxed P-norm Von Mises stress adjoints, passive solid/void `DesignZone`s, live `topopt.iteration` WS events, `Float32` density endpoint, zero-halo Marching Cubes + Taubin watertight `.STL` export, and FD/KKT/benchmark verification |
| **Phase 4** | **Multi-Format CAD, Binary Exchange & Web Frontend** | **Done** | Pure-MIT VTK XML (`.vtp`, `.vti`, `.vtu`) + `.glb` binary exporters, `.OBJ`/`.PLY`/`.STEP` importers, persisted TopOpt history, and React 19 + TS + Tailwind v4 + R3F (BVH flood-fill) + VTK.js (warp, XYZ clipping, probe, `ImageMarchingCubes`) + Recharts convergence/compare UI with off-React memory registry (`pnpm`) |
| **Phase 4.5** | **Simple/Advanced UX, Section Band, Fast TopOpt & Clean Sessions** | **Done** | 4-step Simple Mode wizard + Advanced Mode toggle, conformal **Gmsh (`C3D10`/`C3D4`)** & scale-invariant **`H8`**, **`SurfacePatchSelector`** + **`TorqueLoad`**, **2-Plane Section Band** + **Rodrigues Rotational Warp**, fast warm-started **`pyamg` PCG TopOpt**, 3D-print infill/weight homogenization, scale bars + 2-pt 3D ruler, `1×` real VTK deformation, `?` HelpTips, and clean empty sessions |
| **Phase 4.6** | **Verifiable CAE Platform & Advanced Solvers (10 Sub-Phases)** | **In Progress (`4.6.1`–`4.6.4` Done)** | **`4.6.1` Done** (Pre-Flight, SVD mechanism detector, `H8` B-bar, `HEX20`, telemetry); **`4.6.2` Done** (Local refinement, 3D quality map, histograms, convergence studies); **`4.6.3` Done** (Custom materials, 12-material library & FDM orthotropy); **`4.6.4` Done** (Roller/symmetry/pinned, support sets, vertex picking, gravity & load combinations); `4.6.5` Principal/Tresca, `Rx..Mz` reaction recovery/table/CSV, `Passed/Warning/Failed` equilibrium validation, 3D reaction glyphs, synced compare & `.topologic.zip`; `4.6.6` Modal & linear buckling; `4.6.7` High-cycle fatigue; `4.6.8` 3D-print/CNC TopOpt constraints + mandatory re-validation; `4.6.9` Parametric sensitivity & Pareto explorer; `4.6.10` Formal V&V benchmarks (incl. 5 reaction benchmarks), templates & batch CLI/API (no AI) |
| **Phase 5** | **Fusion 360 Add-In & Cloud Adapters** | **Planned** | Hybrid-API Python Fusion 360 Add-In (`CadFaceTagSelector`, local/remote server mode, live Palette, MeshBody re-import) + S3/Postgres/Redis Cloud adapters |

See [`ROADMAP.md`](./ROADMAP.md) for the full multi-phase technical plan and [`CHANGELOG.md`](./CHANGELOG.md) for release notes.

---

## Architecture Overview

`Topo_Logic` enforces **Clean / Hexagonal Architecture (Ports & Adapters)** with **Local-First, Cloud-Ready** infrastructure:

```mermaid
flowchart TB
    subgraph Clients["Decoupled Clients (OpenAPI + WS + Binary VTK/GLB/Float32)"]
        WEB["Web Frontend (React + R3F + VTK.js)"]
        FUSION["Fusion 360 Add-In (Phase 5 Roadmap)"]
        CLI["CLI (topo-logic)"]
    end

    subgraph Interfaces["Interfaces Layer"]
        API["FastAPI REST + WebSocket"]
        CLICMD["CLI Entrypoint"]
    end

    subgraph Application["Application Layer"]
        UC["Use Cases: ProjectService | IngestGeometry | GenerateMesh | RunStaticFem | RunTopOpt | JobService"]
        PORTS["Protocol Ports: Importer | Repairer | Mesher | Solver | Optimizer | Reconstructor | Storage | Repo | Queue | EventBus"]
    end

    subgraph Domain["Pure Domain Layer (Zero External Dependencies)"]
        DOM["Units & Scale Guard | Materials | Geometry | Boundary & LoadCases | Study Configs | Job State Machine"]
    end

    subgraph Infrastructure["Infrastructure Layer (Swappable Adapters)"]
        MESH["CompositeGeometryImporter (.STL/.OBJ/.PLY/.STEP) | TrimeshSurfaceRepairer | VoxelH8Mesher | GmshCliMesher"]
        FEM["StaticFemSolver (H8/C3D4/C3D10 | splu & pyamg PCG | .vtp/.vtu & Float32)"]
        TOPOPT["SimpTopologyOptimizer (OC & MIT MMA | P-norm Stress) | WatertightStlReconstructor | .vti/.glb"]
        STORE["LocalFsArtifactStorage | SqliteRepositories (WAL)"]
        EXEC["InMemoryEventBus | LocalJobQueue"]
    end

    WEB & FUSION & CLI --> API
    CLI --> CLICMD
    API & CLICMD --> UC
    UC --> DOM
    UC -.-> PORTS
    MESH & FEM & TOPOPT & STORE & EXEC -.implements.-> PORTS
```

---

## Core Engineering Capabilities

- **3D Surface Ingestion & Repair (`.STL`, `.OBJ`, `.PLY`, `.STEP` — `v0.4.0a0` Operational)**:
  - Binary/ASCII `.STL`, `.OBJ`, `.PLY` via MIT `trimesh` plus optional external `Gmsh` CLI `.STEP`/`.STP` tessellation; tolerance-based vertex merging, degenerate/duplicate face cleanup, hole filling, normal/winding repair, watertightness & non-manifold edge audit, automatic unit-scale sanity checks (`mm_N_MPa` vs. `m_N_Pa`), and glTF 2.0 (`.glb`) viewport preview export.
- **Client-Agnostic Boundary Conditions & Multi-Loadcase Domain**:
  - `TriangleSetSelector` (Web viewport BVH dihedral flood-fill), `PlaneSelector` & `BoundingBoxSelector` (CLI & analytical benchmarks), and `CadFaceTagSelector` (`.STEP` & Fusion 360 B-Rep faces).
  - Supports multiple weighted `LoadCase` definitions and non-design solid/void `DesignZone` tags.
- **3D FEM, SIMP Topology Optimization & Dual Web CAE Viewport (`v0.2.0-alpha`–`v0.6.0-alpha` Operational)**:
  - Isotropic material library (`GET /api/v1/materials`: `Steel AISI 1020`, `Aluminum 6061-T6`, `Titanium Ti-6Al-4V`, `PLA`, `PETG`) with automatic unit conversion.
  - 3D Linear Static FEM (`H8`, `C3D4`, `C3D10`) with Direct (`splu`) & warm-started `pyamg` PCG solvers, `TorqueLoad`, `SurfacePatchSelector`, 2-Plane `SectionBandConfig`, Von Mises / safety factor / equilibrium checks, one-click FEM validation of optimized parts, and binary `.vtp`, `.vtu`, and `Float32` fields.
  - 3D SIMP Topology Optimization supporting **Optimality Criteria (OC)** compliance minimization and MIT-licensed **MMA + P-norm Von Mises stress-constrained** optimization, sparse `cKDTree` cone + Heaviside filtering, unit-consistent `WeightSavingsMetrics` (`g`, `kg`, `%`), live `topopt.iteration` WebSocket streaming, `.vti` 3D density grids, `.vtu`, `.glb`, and watertight Marching Cubes + Taubin `.STL` reconstruction.
  - Decoupled **Web CAE Frontend** (`frontend/`, managed with `pnpm`): React 19, TypeScript, Tailwind CSS v4, shadcn/ui, 4-step **Simple Mode** wizard + **Advanced Mode** toggle, React Three Fiber + `three-mesh-bvh`, VTK.js (`vtkWarpVector` + Rodrigues rotational torsion warp, XYZ clipping, point probe, `vtkImageMarchingCubes`), Zustand UI metadata stores + off-React `SceneResourceRegistry`, TanStack Query, Recharts live TopOpt convergence plots, and clean ephemeral session startup.

---

## Prerequisites & External Dependencies

Before installing and running `Topo_Logic` locally, ensure the following tools are available:

| Dependency | Version / Role | Required? | Notes |
| :--- | :--- | :--- | :--- |
| **Python** | `3.11` or `3.12` (recommended) | **Required** | Powers the FEM/TopOpt core, FastAPI backend, and CLI |
| **Node.js & `pnpm`** | Node `20+`, `pnpm` (`10+` / `12`) | **Required (Web UI)** | Enable `pnpm` via `corepack enable` or `npm install -g pnpm` |
| **WebGL 2 Browser** | Chrome, Edge, or Firefox | **Required (Web UI)** | Used by Three.js / React Three Fiber and VTK.js 3D viewports |
| **Gmsh CLI** | External binary (`gmsh` / `gmsh.exe`) | **Optional (Recommended)** | Enables smooth conformal **`C3D10` / `C3D4`** tetrahedral meshes (great for small/curved parts) and **`.STEP` / `.STP`** CAD import. Without Gmsh, `.STL`/`.OBJ`/`.PLY` + **`H8` voxel meshes** still work out of the box |
| **Playwright Chromium** | Browser runtime for E2E tests | **Optional (Tests only)** | Install once with `pnpm exec playwright install chromium` before `pnpm run test:e2e` |

### Installing External `Gmsh` CLI (Optional, Recommended)

`Topo_Logic` invokes `Gmsh` strictly as an **external CLI subprocess** (preserving core MIT licensing) and automatically discovers it in this order:
1. Explicit environment variable: `TOPO_GMSH_PATH=/path/to/gmsh`
2. System `PATH` (`gmsh` or `gmsh.exe`)
3. Standard OS locations:
   - **Windows**: `%LOCALAPPDATA%\Topo_Logic\tools\gmsh\gmsh.exe` or `C:\Program Files\Gmsh\gmsh.exe` (download the standalone zip from [gmsh.info](https://gmsh.info/) and extract `gmsh.exe` into either folder)
   - **Linux (Debian/Ubuntu)**: `sudo apt install gmsh` (`/usr/bin/gmsh`)
   - **macOS (Homebrew)**: `brew install gmsh` (`/usr/local/bin/gmsh` or `/opt/homebrew/bin/gmsh`)

Verify detection anytime with `GET /api/v1/health` (`"gmsh_available": true`).

---

## Quickstart (Local Development)

### 1. Create a Virtual Environment & Install Backend (Python 3.11+)

**Windows (PowerShell):**
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\pip.exe install -e ".[dev]"
```

**Linux / macOS:**
```bash
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/pip install -e ".[dev]"
```

*(Optionally install `.[topopt,dev]` if you want optional `scikit-fem` extras alongside `pyamg` and `scikit-image`.)*

### 2. Inspect CLI & Start the Backend API

**Windows (PowerShell):**
```powershell
.\.venv\Scripts\topo-logic.exe info
.\.venv\Scripts\topo-logic.exe serve --host 127.0.0.1 --port 8000
```

**Linux / macOS:**
```bash
.venv/bin/topo-logic info
.venv/bin/topo-logic serve --host 127.0.0.1 --port 8000
```

- By default, `topo-logic serve` **clears previous SQLite data & artifacts on startup** so every launch begins with a clean workspace (zero preloaded parts or stale simulation history). Pass `--persist-data` if you explicitly want to keep data across server restarts, or `--data-dir <path>` to customize storage.
- Interactive OpenAPI / Swagger documentation is available at `http://127.0.0.1:8000/docs`.

#### Useful Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `TOPO_GMSH_PATH` | *(auto-discovered)* | Full path to external `gmsh` / `gmsh.exe` CLI binary |
| `TOPO_LOGIC_DATA_DIR` | `.topo_logic_data` | Directory for SQLite database and generated mesh/result artifacts |
| `TOPO_LOGIC_HOST` | `127.0.0.1` | API bind host |
| `TOPO_LOGIC_PORT` | `8000` | API bind port |
| `TOPO_LOGIC_MAX_WORKERS` | `2` | Background simulation worker threads |
| `TOPO_LOGIC_MAX_UPLOAD_MB` | `100` | Maximum 3D file upload size in MB |

### 3. Run the Web CAE Frontend (`pnpm`)

```powershell
# Enable pnpm via Node Corepack if not installed globally:
# corepack enable

cd frontend
pnpm install --frozen-lockfile
pnpm run dev
```

Vite serves the Web CAE app at `http://127.0.0.1:5173` and proxies `/api` and `/ws` requests to `http://127.0.0.1:8000`.

### 4. Run Quality Checks & Tests

```powershell
# Backend (Windows paths; use .venv/bin/... on Linux/macOS)
.\.venv\Scripts\ruff.exe check src tests
.\.venv\Scripts\mypy.exe src/topo_logic
.\.venv\Scripts\pytest.exe -v

# Frontend (inside frontend/)
pnpm run typecheck
pnpm run lint
pnpm run test
pnpm run build

# One-time Chromium install for browser E2E, then run E2E (starts backend + Vite automatically)
pnpm exec playwright install chromium
pnpm run test:e2e
```

---

## Technical Documentation (Spanish / Documentación de Mantenimiento)

Comprehensive architecture, mathematical, API, and maintenance guides are maintained in Spanish under [`docs/`](./docs/README.md):

- [`docs/README.md`](./docs/README.md) — Documentation index & onboarding guide
- [`docs/arquitectura.md`](./docs/arquitectura.md) — Hexagonal architecture, design patterns, dependency rules, and Local-to-Cloud migration guide
- [`docs/flujo-ingenieria.md`](./docs/flujo-ingenieria.md) — Unit consistency, `.STL` repair pipeline, 3D FEM, SIMP (OC/MMA + P-norm stress), and watertight reconstruction
- [`docs/contrato-api.md`](./docs/contrato-api.md) — Client-agnostic REST, WebSocket, and binary `Float32` contracts
- [`docs/integracion-fusion360.md`](./docs/integracion-fusion360.md) — Architecture blueprint for the future Hybrid-API Fusion 360 Add-In
- [`docs/guia-mantenimiento.md`](./docs/guia-mantenimiento.md) — Developer handbook & step-by-step extension recipes
- [`docs/adr/`](./docs/adr/0001-arquitectura-hexagonal-python.md) — Architecture Decision Records (`0001`–`0005`)

---

## Inspirational Open-Source Ecosystem & License Hygiene

`Topo_Logic` is released under the [**MIT License**](./LICENSE). To preserve clean MIT licensing for all downstream users, reusable code is adapted solely from permissive **MIT / BSD** libraries (`ToPy`, `PyTopo3D`, `pyMOTO`, `scikit-fem`, `trimesh`, `pyamg`), while copyleft projects (`TopOpt_in_PETSc` LGPL-2.1, `mmapy` GPL-3.0) serve strictly for conceptual algorithmic study. Optional `Gmsh` meshing in Phase 2 runs exclusively as an external CLI subprocess adapter.
