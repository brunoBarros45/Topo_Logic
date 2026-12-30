# Contrato de API Agnóstico de Cliente (`REST + WebSocket + Binary`)

La API HTTP/WebSocket de `Topo_Logic` es la frontera oficial consumida por el futuro **Frontend Web**, el **CLI** y el futuro **Add-In de Autodesk Fusion 360**.

---

## 1. Endpoints Implementados (Fases 1, 2, 3 y 4 Operativas)

### 1.1. Salud y Descubrimiento de Capacidades
- `GET /api/v1/health`
  - Respuesta `200 OK`:
    ```json
    {
      "status": "ok",
      "version": "0.6.11a0",
      "execution_mode": "local_first",
      "supported_formats": ["obj", "ply", "step", "stl"],
      "gmsh_available": true,
      "supported_elements": ["H8", "HEX20", "C3D4", "C3D10"]
    }
    ```
  - Uso clave: tanto el Frontend Web como el Add-In de Fusion 360 consultan este endpoint al arrancar para verificar conectividad y qué formatos 3D acepta el servidor.

### 1.2. Catálogo de Materiales Isotrópicos
- `GET /api/v1/materials?unit_system=mm_N_MPa|m_N_Pa` (`200 OK`) — Lista los 12 presets de ingeniería (`steel_aisi_1020`, `aluminum_6061_t6`, `aluminum_7075_t6`, `stainless_304`, `titanium_ti6al4v`, `pla_generic`, `petg_generic`, `abs_generic`, `asa_generic`, `nylon_pa12`, `petg_cf`, `tough_resin_sla`) con `provenance`, `cost_per_kg` y constantes de fatiga.
- `GET /api/v1/materials/{material_id}?unit_system=mm_N_MPa|m_N_Pa` (`200 OK` | `404 ErrorEnvelope`)

### 1.3. Proyectos
- `POST /api/v1/projects` (`201 Created`) — `{ "name": "...", "description": "..." }`
- `GET /api/v1/projects` (`200 OK`)
- `GET /api/v1/projects/{project_id}` (`200 OK`)

### 1.4. Ingesta Multi-Formato (`.STL`, `.OBJ`, `.PLY`, `.STEP`), Diagnóstico y Descarga (Fases 1 y 4)
- `POST /api/v1/projects/{project_id}/geometries/upload` (`201 Created`, `multipart/form-data`)
  - Campos form:
    - `file`: archivo `.stl`, `.obj`, `.ply`, `.step` o `.stp`
    - `unit_system`: `"mm_N_MPa"` *(default)* | `"m_N_Pa"`
    - `axis_convention`: `"Z_up"` *(default)* | `"Y_up"`
    - `auto_repair`: `true` *(default)* | `false`
  - Devuelve `GeometryAssetResponse` con métricas (`vertex_count`, `triangle_count`, `is_watertight`, `boundary_edge_count`, `non_manifold_edge_count`, `volume`, `surface_area`, `bounds`), `scale_guard` y `repair_report`.
- `GET /api/v1/projects/{project_id}/geometries` (`200 OK`)
- `GET /api/v1/geometries/{geometry_id}` (`200 OK`)
- `GET /api/v1/geometries/{geometry_id}/download?variant=repaired|raw` (`200 OK`, `application/octet-stream`)
- `GET /api/v1/geometries/{geometry_id}/preview.glb?variant=repaired|raw` (`200 OK`, `model/gltf-binary`) — Exporta la superficie como glTF 2.0 binario (`.glb`) para el visor React Three Fiber. *(Si `variant=raw` en formatos no-STL requiere `auto_repair=true`.)*

### 1.5. Mallado Volumétrico y Superficie de Picking (Fases 2, 4 y 4.5)
- `POST /api/v1/projects/{project_id}/meshes` (`201 Created`) — `{ "geometry_id": "...", "element_type": "H8"|"C3D4"|"C3D10", "target_element_size": 5.0 | null, "quality": "coarse"|"medium"|"fine"|"ultra" }` (si se omite `target_element_size`, calcula el tamaño óptimo invariante a la escala según `quality`; devuelve `volume_fidelity_percent`).
- `GET /api/v1/projects/{project_id}/meshes` (`200 OK`)
- `GET /api/v1/meshes/{mesh_id}` (`200 OK`)
- `GET /api/v1/meshes/{mesh_id}/surface` (`200 OK`) — Devuelve vértices `nodes` y triángulos exteriores `surface_triangles` indexados 1:1 a los nodos volumétricos.
- `GET /api/v1/meshes/{mesh_id}/surface.glb` (`200 OK`, `model/gltf-binary`) — Superficie exterior en glTF 2.0 binario preservando índices de vértice.
- `GET /api/v1/meshes/{mesh_id}/surface.vtp` (`200 OK`, `application/octet-stream`) — Superficie exterior en `VTK XML PolyData` comprimido con `zlib`.
- `GET /api/v1/projects/{project_id}/geometries/{geometry_id}/mesh-estimate?element_type=H8|HEX20|C3D4|C3D10&quality=coarse|medium|fine|ultra` (`200 OK`) — Estima el tamaño objetivo (`estimated_element_size`) y cantidad aproximada de elementos antes de mallar.
- `GET /api/v1/meshes/{mesh_id}/quality` (`200 OK`) — Devuelve `MeshQualityReportResponse` (`scaled_jacobian`, `aspect_ratio`, `element_size`, percentiles `p05`/`p95`, histogramas y conteo/porcentaje de elementos pobres).
- `GET /api/v1/meshes/{mesh_id}/quality.vtp` (`200 OK`, `application/octet-stream`) — Superficie exterior con métricas nodales proyectadas (`scaled_jacobian`, `aspect_ratio`, `element_size`) para el Mapa de Calidad 3D en `VTK.js`.
- `POST /api/v1/projects/{project_id}/studies/fem/convergence` (`200 OK`) — Ejecuta un estudio de convergencia de malla secuencial (`coarse` → `medium` → `fine`) devolviendo errores relativos y detección de posible singularidad de tensiones.

### 1.6. Estudios FEM Estáticos Multi-Loadcase, Campos `Float32` y Exportación `.vtp`/`.vtu` (Fases 2, 4 y 4.5)
- `POST /api/v1/projects/{project_id}/studies/fem` (`202 Accepted` -> `JobResponse`) — Recibe `geometry_id`, `mesh_id`, `unit_system`, `material` (`preset_id` o constantes propias + `orthotropy` FDM opcional), `region_materials[]`, `regions` (`plane`, `bounding_box`, `triangle_set`, `surface_patch`, `point_proximity`, `cad_face_tag`), `supports` (`fixed`, `roller`, `symmetry`, `pinned`, `displacement`, `support_set_name`, `local_frame`), `load_cases[]` (`force`, `pressure`, `torque`, `gravity`) y `load_combinations[]`.
- `GET /api/v1/jobs/{job_id}/fem-summary` (`200 OK`) — Devuelve `FemResultSummaryResponse` con `mesh_id`, compliance, rangos de desplazamiento/Von Mises, factor de seguridad mínimo y chequeo de equilibrio estático por caso de carga.
- `GET /api/v1/jobs/{job_id}/fields/{load_case_id}?field=displacement|displacement_magnitude|von_mises|safety_factor` (`200 OK`, `application/octet-stream`) — Devuelve buffer binario little-endian `Float32` con headers `X-Topo-Dtype`, `X-Topo-Shape`, `X-Topo-Unit`, `X-Topo-Min`, `X-Topo-Max`.
- `GET /api/v1/jobs/{job_id}/fem-results/{load_case_id}.vtp` (`200 OK`, `application/octet-stream`) — Superficie exterior con todos los `PointData` FEM para renderizado interactivo en `VTK.js`.
- `GET /api/v1/jobs/{job_id}/fem-results/{load_case_id}.vtu` (`200 OK`, `application/octet-stream`) — Malla volumétrica completa + resultados nodales en `VTK XML UnstructuredGrid` para ParaView/auditoría externa.
- `GET /api/v1/jobs/{job_id}/reactions.csv?load_case_id=...` (`200 OK`, `text/csv`) — Exporta reacciones traslacionales/rotacionales globales y locales (`Rx..Mz`) por apoyo y total.
- `GET /api/v1/jobs/{job_id}/fem-results/{load_case_id}/histogram?field=von_mises&bins=16` (`200 OK`) — Histograma de distribución de tensiones/deformaciones nodales.
- `POST /api/v1/jobs/{job_id}/fem-results/{load_case_id}/path-plot` (`200 OK`) — Muestrea un campo escalar a lo largo de un segmento `A → B`.
- `GET /api/v1/jobs/{job_id}/report.html` (`200 OK`, `text/html`) — Informe técnico imprimible con telemetría, resultados FEM, tabla de reacciones y estado de equilibrio.
- `GET /api/v1/projects/{project_id}/export.topologic.zip` (`200 OK`, `application/zip`) y `POST /api/v1/projects/import-bundle` (`201 Created`) — Empaquetado/restauración portátil del proyecto.

### 1.7. Optimización Topológica 3D, Historial y Artefactos `.vti`/`.vtu`/`.glb`/`.stl` (Fases 3 y 4)
- `POST /api/v1/projects/{project_id}/studies/topopt` (`202 Accepted` -> `JobResponse`) — Recibe `geometry_id`, `mesh_id` (malla `H8`), `unit_system`, `material`, `regions`, `supports`, `load_cases[]`, `target_volume_fraction`, `penalty`, `filter_kind` (`cone_density` | `heaviside_projection`), `optimizer_kind` (`oc` | `mma`), `stress_constraint` (`enabled`, `max_von_mises`, `p_norm_exponent`, `use_adaptive_scaling`) y `design_zones[]` (`passive_solid` | `passive_void`).
- `GET /api/v1/jobs/{job_id}/topopt-summary` (`200 OK`) — Devuelve `TopOptResultSummaryResponse` (`mesh_id`, `iterations_completed`, `converged`, `final_compliance`, `final_volume_fraction` y `weight_savings` en `kg`, `g` y `%`).
- `GET /api/v1/jobs/{job_id}/topopt-history` (`200 OK`) — Devuelve `TopOptHistoryResponse` (`job_id`, `points[]`) con toda la serie iterativa persistida para gráficos Recharts y comparación multi-simulación.
- `GET /api/v1/jobs/{job_id}/topopt-densities.vti` (`200 OK`, `application/octet-stream`) — Grilla 3D de densidades con halo de ceros de 1 vóxel en `VTK XML ImageData` (`.vti`) para `vtkImageMarchingCubes` en `VTK.js`.
- `GET /api/v1/jobs/{job_id}/topopt-results.vtu` (`200 OK`, `application/octet-stream`) — Malla `H8` completa con `CellData` `density` y `density_raw` en `VTK XML UnstructuredGrid`.
- `GET /api/v1/jobs/{job_id}/reconstructed-stl` (`200 OK`, `application/octet-stream`) — Descarga la superficie `.STL` binaria *watertight* reconstruida por Marching Cubes (con halo de ceros) + suavizado Taubin en coordenadas CAD del modelo original.
- `GET /api/v1/jobs/{job_id}/reconstructed.glb` (`200 OK`, `model/gltf-binary`) — Descarga la superficie reconstruida en glTF 2.0 binario.
- `GET /api/v1/jobs/{job_id}/densities` (`200 OK`, `application/octet-stream`) — Devuelve densidades físicas `Float32` little-endian por elemento activo junto con headers `X-Topo-Dtype`, `X-Topo-Shape`, `X-Topo-Voxel-Shape`, `X-Topo-Min`, `X-Topo-Max`.

### 1.8. Jobs y Cancelación Cooperativa
- `GET /api/v1/projects/{project_id}/jobs` (`200 OK`)
- `GET /api/v1/jobs/{job_id}` (`200 OK`)
- `POST /api/v1/jobs/{job_id}/cancel` (`200 OK`)

### 1.9. Streaming en Tiempo Real (`WebSocket`)
- `WS /ws/jobs/{job_id}`
  - Al conectarse envía inmediatamente un frame `job.snapshot` con el estado actual del trabajo.
  - Emite eventos incrementales conforme avanzan las etapas (`job.meshing`, `job.solving`, `job.optimizing`, `topopt.iteration`, `job.completed`, `job.cancelled`, `job.failed`).
  - Formato de frame de iteración TopOpt (`topopt.iteration` / progreso):
    ```json
    {
      "event_type": "topopt.iteration",
      "job_id": "uuid",
      "status": "optimizing",
      "progress": 0.45,
      "message": "Iteration 36/80",
      "payload": {
        "iteration": 36,
        "compliance": 12.48,
        "volume_fraction": 0.301,
        "max_density_change": 0.018,
        "max_von_mises": 142.3,
        "strain_energy": 6.24,
        "remaining_mass_kg": 0.421,
        "penalty": 3.0,
        "beta": 1.0
      }
    }
    ```

---

## 2. Formato Estándar de Errores (`ErrorEnvelope`)

Todas las excepciones de dominio se mapean automáticamente a HTTP limpio (`404`, `409`, `413`, `415`, `422`, `400`):

```json
{
  "code": "unsupported_format",
  "message": "Format '.usd' is not supported. Supported formats: ['obj', 'ply', 'step', 'stl'].",
  "details": {
    "format": "usd",
    "supported_formats": ["obj", "ply", "step", "stl"]
  }
}
```

---

## 3. Contratos Planificados para Fase 5 (`[Fase 5]`)

- `[Fase 5]` Integración nativa del **Add-In de Autodesk Fusion 360** usando este mismo contrato REST/WS/Binario y selectores `CadFaceTagSelector` persistentes por atributo B-Rep.
- `[Fase 5]` Adaptadores Cloud opcionales (almacenamiento de artefactos compatible S3, repositorio Postgres y cola distribuida Redis) detrás de los mismos puertos hexagonales.
