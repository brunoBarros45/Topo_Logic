import { Crosshair, Play, Plus, Square, Trash2, Wand2 } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import {
  useCancelJobMutation,
  useGeometriesQuery,
  useJobsQuery,
  useMaterialsQuery,
  useMeshConvergenceMutation,
  useMeshesQuery,
  useSubmitFemMutation,
  useSubmitTopOptMutation,
} from "@/api/queries";
import { MaterialEditorCard } from "@/features/materials/MaterialEditorCard";
import { MeshConvergencePanel } from "@/features/analytics/MeshConvergencePanel";
import type {
  DesignZoneType,
  FilterKind,
  H8Formulation,
  OptimizerKind,
  SolverKind,
} from "@/api/types";
import { useJobStream } from "@/api/useJobStream";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { HelpTip } from "@/components/ui/help-tip";
import { Input, Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { sceneRegistry } from "@/engine/sceneRegistry";
import { computeInfillEstimate } from "@/engine/infillModel";
import { BandSectionCard } from "@/features/wizard/BandSectionCard";
import { useT } from "@/i18n/useT";
import { usePostProcessStore } from "@/stores/postProcessStore";
import {
  compileSectionBand,
  inferTorsionAxis,
  useStudyBuilderStore,
  type ActiveStudyMode,
} from "@/stores/studyBuilderStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export function StudyBuilderPanel() {
  const t = useT();
  const {
    activeProjectId,
    activeGeometryId,
    activeMeshId,
    activeJobId,
    setActiveJobId,
    setViewportMode,
    announce,
  } = useWorkspaceStore();

  const s = useStudyBuilderStore();
  const pp = usePostProcessStore();
  const geometriesQuery = useGeometriesQuery(activeProjectId);
  const materialsQuery = useMaterialsQuery(s.unitSystem);
  const meshesQuery = useMeshesQuery(activeProjectId);
  const jobsQuery = useJobsQuery(activeProjectId);

  const convergenceMutation = useMeshConvergenceMutation(activeProjectId);
  const femMutation = useSubmitFemMutation(activeProjectId);
  const topoptMutation = useSubmitTopOptMutation(activeProjectId);
  const cancelMutation = useCancelJobMutation(activeProjectId);

  const activeGeometry =
    geometriesQuery.data?.find((g) => g.id === activeGeometryId) ?? null;
  const activeMesh =
    meshesQuery.data?.find(
      (m) => m.id === activeMeshId && m.geometry_id === activeGeometryId,
    ) ?? null;
  const activeJob = jobsQuery.data?.find((j) => j.id === activeJobId) ?? null;
  const liveStream = useJobStream(
    activeJobId,
    activeProjectId,
    activeJob?.status ?? null,
  );

  // Form local helper states
  const [selectedRegionId, setSelectedRegionId] = useState("");
  const [planeOriginX, setPlaneOriginX] = useState("0");
  const [planeNormX, setPlaneNormX] = useState("1");
  const [planeNormZ, setPlaneNormZ] = useState("0");
  const [forceZ, setForceZ] = useState("-500");
  const [torqueNm, setTorqueNm] = useState("10");
  const [zoneType, setZoneType] = useState<DesignZoneType>("passive_solid");

  const modeId = useId();
  const matId = useId();
  const pickNameId = useId();
  const regSelectId = useId();
  const optId = useId();
  const filterId = useId();
  const solverId = useId();
  const stressSwId = useId();
  const softSpringsId = useId();

  const resolvedRegionId =
    s.regions.find((r) => r.id === selectedRegionId)?.id ?? s.regions[0]?.id ?? "";

  const handleLoadCantileverPreset = () => {
    const meshKey = activeMeshId ? `mesh-glb:${activeMeshId}` : null;
    const geomKey = activeGeometryId ? `geom-glb:${activeGeometryId}` : null;
    const res = sceneRegistry.get(meshKey) ?? sceneRegistry.get(geomKey);
    if (res && res.kind === "r3f-mesh") {
      s.loadCantileverPreset(res.boundsMin, res.boundsMax);
      return;
    }
    s.loadCantileverPreset([0, 0, 0], [50, 20, 20]);
  };

  const handleRunStudy = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !activeGeometryId || !activeMeshId || !activeMesh) return;

    const matchedMat =
      (materialsQuery.data ?? []).find((m) => m.id === s.materialPresetId) ?? null;
    const infillEst =
      activeGeometry && matchedMat
        ? computeInfillEstimate({
            volume: activeGeometry.diagnostics.volume,
            surfaceArea: activeGeometry.diagnostics.surface_area,
            unitSystem: s.unitSystem,
            densityKgM3: matchedMat.density_kg_m3,
            youngsModulus: matchedMat.youngs_modulus,
            yieldStrength: matchedMat.yield_strength,
            infillPercent: s.infillPercent,
            shellThicknessMm: s.shellThicknessMm,
            pattern: s.infillPattern,
          })
        : null;
    const coreRelativeDensity = s.infillPercent / 100;
    const shellFraction = infillEst?.shellFraction ?? 0;

    const orthoPayload = s.orthotropy.enabled ? s.orthotropy : null;
    const materialPayload = s.useCustomMaterial
      ? {
          name: s.customMaterial.name,
          youngs_modulus: s.customMaterial.youngs_modulus,
          poissons_ratio: s.customMaterial.poissons_ratio,
          yield_strength: s.customMaterial.yield_strength,
          density: s.customMaterial.density,
          relative_density: coreRelativeDensity,
          shell_fraction: shellFraction,
          infill_pattern: s.infillPattern,
          provenance: s.customMaterial.provenance,
          cost_per_kg: s.customMaterial.cost_per_kg,
          fatigue_endurance_limit: s.customMaterial.fatigue_endurance_limit,
          fatigue_basquin_slope: s.customMaterial.fatigue_basquin_slope,
          orthotropy: orthoPayload,
        }
      : {
          preset_id: s.materialPresetId,
          relative_density: coreRelativeDensity,
          shell_fraction: shellFraction,
          infill_pattern: s.infillPattern,
          orthotropy: orthoPayload,
        };

    const plainRegions = s.regions.map(({ id, name, selector }) => ({
      id,
      name,
      selector,
    }));

    const baseFem = {
      geometry_id: activeGeometryId,
      mesh_id: activeMeshId,
      unit_system: s.unitSystem,
      material: materialPayload,
      regions: plainRegions,
      supports: s.supports,
      load_cases: s.loadCases,
      element_type: activeMesh.element_type,
      solver_kind: s.solverKind,
      h8_formulation: s.h8Formulation,
      section_band: compileSectionBand(
        s.bandSection,
        activeGeometry?.diagnostics.bounds ?? null,
      ),
      soft_springs: s.softSprings,
      load_combinations: s.loadCombinations,
    };

    if (s.studyMode === "static_fem") {
      pp.setActiveTorsionAxis(
        inferTorsionAxis(
          s.loadCases,
          s.regions,
          s.patchMetadata,
          activeGeometry?.diagnostics.bounds ?? null,
          s.bandSection,
        ),
      );
      const job = await femMutation.mutateAsync(baseFem);
      setActiveJobId(job.id);
      announce(`FEM queued: ${job.id}`);
      return;
    }

    const job = await topoptMutation.mutateAsync({
      ...baseFem,
      target_volume_fraction: s.targetVolumeFraction,
      penalty: s.penalty,
      e_min_ratio: 1e-9,
      filter_kind: s.filterKind,
      filter_radius_ratio: s.filterRadiusRatio,
      optimizer_kind: s.optimizerKind,
      move_limit: s.moveLimit,
      max_iterations: s.maxIterations,
      convergence_tol: 0.01,
      use_continuation: s.useContinuation,
      stress_constraint: s.stressConstraint,
      design_zones: s.designZones,
    });
    setActiveJobId(job.id);
    announce(`TopOpt queued: ${job.id}`);
  };

  const activeError = femMutation.error ?? topoptMutation.error;
  const isRunning =
    activeJob !== null &&
    !["completed", "cancelled", "failed"].includes(
      liveStream.status ?? activeJob.status,
    );

  return (
    <form onSubmit={handleRunStudy} className="space-y-3">
      {/* Study Mode & Solver */}
      <Card className="space-y-2.5">
        <div className="flex items-center justify-between">
          <CardTitle>{t("studyType")}</CardTitle>
          <Button
            variant="outline"
            size="sm"
            onClick={handleLoadCantileverPreset}
            data-testid="cantilever-preset-btn"
          >
            <Wand2 className="h-3 w-3" aria-hidden="true" />
            <span>Cantilever Preset</span>
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor={modeId}>{t("studyType")}</Label>
            <NativeSelect
              id={modeId}
              value={s.studyMode}
              onChange={(e) => s.setStudyMode(e.target.value as ActiveStudyMode)}
            >
              <option value="static_fem">{t("studyFem")}</option>
              <option value="topology_optimization">{t("studyTopOpt")}</option>
            </NativeSelect>
          </div>
          <div>
            <div className="flex items-center gap-1 mb-0.5">
              <Label htmlFor={solverId} className="mb-0">Solver</Label>
              <HelpTip topic="Solver" text={t("helpSolverKind")} />
            </div>
            <NativeSelect
              id={solverId}
              value={s.solverKind}
              onChange={(e) => s.setSolverKind(e.target.value as SolverKind)}
            >
              <option value="auto">Auto (&lt;4500 splu / AMG)</option>
              <option value="direct">Direct (splu)</option>
              <option value="pcg_amg">PCG + pyamg</option>
            </NativeSelect>
          </div>
        </div>

        {activeMesh?.element_type === "H8" && (
          <div>
            <div className="flex items-center gap-1 mb-0.5">
              <Label htmlFor={`${solverId}-h8`} className="mb-0">
                {t("h8FormulationLabel")}
              </Label>
              <HelpTip topic={t("h8FormulationLabel")} text={t("helpH8Formulation")} />
            </div>
            <NativeSelect
              id={`${solverId}-h8`}
              value={s.h8Formulation}
              onChange={(e) => s.setH8Formulation(e.target.value as H8Formulation)}
            >
              <option value="b_bar">B-bar (Anti-locking)</option>
              <option value="standard">Standard (2×2×2 Gauss)</option>
            </NativeSelect>
          </div>
        )}

        <div>
          <Label htmlFor={matId}>{t("materialPreset")}</Label>
          <NativeSelect
            id={matId}
            value={s.materialPresetId}
            onChange={(e) => s.setMaterialPresetId(e.target.value)}
          >
            {(materialsQuery.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} (E={m.youngs_modulus} {m.stress_unit})
              </option>
            ))}
          </NativeSelect>
        </div>

        <MaterialEditorCard />
      </Card>

      <BandSectionCard />

      {/* Regions & Flood-Fill */}
      <Card className="space-y-2.5">
        <CardTitle>{t("regionsTitle")}</CardTitle>

        <div className="space-y-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2">
          <Label htmlFor={pickNameId}>{t("pickFloodFill")}</Label>
          <div className="flex gap-1.5">
            <Input
              id={pickNameId}
              value={s.pickingRegionName}
              onChange={(e) => s.setPickingRegionName(e.target.value)}
            />
            <Button
              variant={s.pickingActive ? "default" : "secondary"}
              onClick={() => {
                setViewportMode("setup");
                s.setPickingActive(!s.pickingActive);
              }}
              data-testid="toggle-flood-pick-btn"
            >
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{s.pickingActive ? "Picking..." : "Pick"}</span>
            </Button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>
              {t("creaseAngle")}: {s.creaseAngleDeg}°
            </span>
          </div>
          <Slider
            min={5}
            max={60}
            step={1}
            value={[s.creaseAngleDeg]}
            onValueChange={([val]) => s.setCreaseAngleDeg(val)}
            aria-label={t("creaseAngle")}
          />
        </div>

        <div className="grid grid-cols-4 gap-1.5 items-end">
          <div>
            <Label htmlFor="pl-ox">Plane X</Label>
            <Input
              id="pl-ox"
              type="number"
              value={planeOriginX}
              onChange={(e) => setPlaneOriginX(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="pl-nx">Nx</Label>
            <Input
              id="pl-nx"
              type="number"
              value={planeNormX}
              onChange={(e) => setPlaneNormX(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="pl-nz">Nz</Label>
            <Input
              id="pl-nz"
              type="number"
              value={planeNormZ}
              onChange={(e) => setPlaneNormZ(e.target.value)}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const ox = Number(planeOriginX) || 0;
              const nx = Number(planeNormX) || 0;
              const nz = Number(planeNormZ) || 0;
              const id = s.addPlaneRegion(
                `Plane (${ox})`,
                [ox, 0, 0],
                [nx, 0, nz],
                0.05,
              );
              setSelectedRegionId(id);
            }}
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            <span>Plane</span>
          </Button>
        </div>

        {s.regions.length > 0 && (
          <ul className="space-y-1 max-h-28 overflow-y-auto cae-scroll">
            {s.regions.map((r) => (
              <li
                key={r.id}
                className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => s.setHighlightedRegionId(r.id)}
                  className="flex items-center gap-1.5 text-left truncate cursor-pointer"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: r.color }}
                  />
                  <span className="truncate font-medium">{r.name}</span>
                  <span className="text-[var(--text-muted)]">({r.selector.kind})</span>
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-5 w-5"
                  aria-label={`Remove ${r.name}`}
                  onClick={() => s.removeRegion(r.id)}
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Supports, Loads & Passive Zones */}
      <Card className="space-y-2.5">
        <CardTitle>
          {t("supportsTitle")} & {t("loadsTitle")}
        </CardTitle>

        <div className="space-y-2">
          <div>
            <Label htmlFor={regSelectId}>Target Region</Label>
            <NativeSelect
              id={regSelectId}
              value={resolvedRegionId}
              onChange={(e) => setSelectedRegionId(e.target.value)}
            >
              {s.regions.length === 0 ? (
                <option value="">— No regions —</option>
              ) : (
                s.regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))
              )}
            </NativeSelect>
          </div>

          <div className="flex gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              disabled={!resolvedRegionId}
              onClick={() => s.addSupport(resolvedRegionId)}
            >
              + Fixed Support
            </Button>
            <div className="flex items-center gap-1 flex-1">
              <Input
                type="number"
                value={forceZ}
                aria-label="Force Z"
                onChange={(e) => setForceZ(e.target.value)}
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={!resolvedRegionId}
                onClick={() => {
                  const lcId = s.loadCases[0]?.id ?? "lc-1";
                  s.addLoad(lcId, {
                    kind: "force",
                    region_id: resolvedRegionId,
                    force_vector: [0, 0, Number(forceZ) || -500],
                  });
                }}
              >
                + Fz (N)
              </Button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              step="any"
              value={torqueNm}
              aria-label="Torque Nm"
              onChange={(e) => setTorqueNm(e.target.value)}
            />
            <Button
              variant="secondary"
              size="sm"
              disabled={!resolvedRegionId}
              onClick={() => {
                const lcId = s.loadCases[0]?.id ?? "lc-1";
                const nm = Number(torqueNm) || 10;
                const val = s.unitSystem === "mm_N_MPa" ? nm * 1000 : nm;
                s.addLoad(lcId, {
                  kind: "torque",
                  region_id: resolvedRegionId,
                  torque_magnitude: val,
                });
              }}
            >
              + Torque (N·m)
            </Button>
          </div>

          <div className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5 text-[11px]">
            <div className="flex items-center gap-1">
              <Label htmlFor={softSpringsId} className="mb-0">
                {t("wringModeTitle")}
              </Label>
              <HelpTip topic={t("wringModeTitle")} text={t("helpWringMode")} />
            </div>
            <Switch
              id={softSpringsId}
              checked={s.softSprings}
              onCheckedChange={s.setSoftSprings}
            />
          </div>

          <div className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5 text-[11px]">
            <div className="flex items-center gap-1">
              <span>{t("gravityLabel")}</span>
              <HelpTip topic={t("gravityLabel")} text={t("helpGravity")} />
            </div>
            <Switch
              checked={s.loadCases[0]?.loads.some((ld) => ld.kind === "gravity") ?? false}
              onCheckedChange={(checked) => s.toggleGravityLoad(checked, "-Z")}
              aria-label={t("gravityLabel")}
            />
          </div>

          <div className="flex flex-wrap gap-1">
            {s.supports.map((sup, i) => (
              <Badge key={`${sup.region_id}-${i}`} variant="success">
                <span>
                  {sup.support_type}: {sup.region_id}
                  {sup.support_set_name ? ` [${sup.support_set_name}]` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => s.removeSupport(i)}
                  aria-label="Remove support"
                  className="ml-1 hover:text-white cursor-pointer"
                >
                  ×
                </button>
              </Badge>
            ))}
            {s.loadCases.flatMap((lc) =>
              lc.loads.map((ld, i) => (
                <Badge key={`${lc.id}-${i}`} variant="warning">
                  <span>
                    {ld.kind === "force"
                      ? `F[${ld.force_vector.join(",")}]`
                      : ld.kind === "torque"
                        ? `T=${ld.torque_magnitude.toFixed(1)}`
                        : ld.kind === "gravity"
                          ? `g[${ld.acceleration_vector.join(",")}]`
                          : `P=${ld.magnitude}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => s.removeLoad(lc.id, i)}
                    aria-label="Remove load"
                    className="ml-1 hover:text-white cursor-pointer"
                  >
                    ×
                  </button>
                </Badge>
              )),
            )}
          </div>

          {s.loadCases.length >= 1 && (
            <div className="space-y-1 border-t border-[var(--border-subtle)] pt-1.5 text-[10px]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--text-muted)]">
                  {t("loadCombinationsTitle")}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-5 px-1.5 text-[10px]"
                  onClick={() => {
                    const id = `combo-${s.loadCombinations.length + 1}`;
                    const factors: [string, number][] = s.loadCases.map((lc, idx) => [
                      lc.id,
                      idx === 0 ? 1.2 : 1.6,
                    ]);
                    s.addLoadCombination({ id, name: `Combo ${s.loadCombinations.length + 1}`, factors });
                  }}
                >
                  {t("addCombinationBtn")}
                </Button>
              </div>
              {s.loadCombinations.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-1.5 py-0.5 font-mono-tech"
                >
                  <span>
                    {c.name}: {c.factors.map(([lid, f]) => `${f}×${lid}`).join(" + ")}
                  </span>
                  <button
                    type="button"
                    aria-label="Remove combination"
                    className="text-red-400 cursor-pointer"
                    onClick={() => s.removeLoadCombination(c.id)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {s.studyMode === "topology_optimization" && (
          <>
            <Separator />
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span>{t("targetVolume")}:</span>
                <span className="font-mono-tech font-semibold">
                  {(s.targetVolumeFraction * 100).toFixed(0)}%
                </span>
              </div>
              <Slider
                min={0.15}
                max={0.85}
                step={0.05}
                value={[s.targetVolumeFraction]}
                onValueChange={([v]) => s.setTopOptField("targetVolumeFraction", v)}
                aria-label={t("targetVolume")}
              />

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="flex items-center gap-1 mb-0.5">
                    <Label htmlFor={optId} className="mb-0">{t("optimizer")}</Label>
                    <HelpTip topic={t("optimizer")} text={t("helpOptimizerKind")} />
                  </div>
                  <NativeSelect
                    id={optId}
                    value={s.optimizerKind}
                    onChange={(e) =>
                      s.setTopOptField("optimizerKind", e.target.value as OptimizerKind)
                    }
                  >
                    <option value="oc">OC (Compliance)</option>
                    <option value="mma">MMA (MIT pyMOTO)</option>
                  </NativeSelect>
                </div>
                <div>
                  <div className="flex items-center gap-1 mb-0.5">
                    <Label htmlFor={filterId} className="mb-0">Filter</Label>
                    <HelpTip topic="Filter" text={t("helpFilterKind")} />
                  </div>
                  <NativeSelect
                    id={filterId}
                    value={s.filterKind}
                    onChange={(e) =>
                      s.setTopOptField("filterKind", e.target.value as FilterKind)
                    }
                  >
                    <option value="cone_density">Cone Filter</option>
                    <option value="heaviside_projection">Cone + Heaviside</option>
                  </NativeSelect>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 items-center">
                <div>
                  <Label htmlFor="max-iters">{t("maxIterations")}</Label>
                  <Input
                    id="max-iters"
                    type="number"
                    min={5}
                    max={250}
                    value={s.maxIterations}
                    onChange={(e) =>
                      s.setTopOptField("maxIterations", Math.max(5, Number(e.target.value) || 20))
                    }
                  />
                </div>
                <div className="flex items-center justify-between pt-4">
                  <div className="flex items-center gap-1">
                    <Label htmlFor={stressSwId} className="mb-0">
                      P-norm σ
                    </Label>
                    <HelpTip topic="P-norm σ" text={t("helpStressConstraint")} />
                  </div>
                  <Switch
                    id={stressSwId}
                    checked={s.stressConstraint.enabled}
                    onCheckedChange={(enabled) => s.setStressConstraint({ enabled })}
                  />
                </div>
              </div>

              {s.stressConstraint.enabled && (
                <div>
                  <Label htmlFor="max-vm">{t("maxVonMises")} (MPa)</Label>
                  <Input
                    id="max-vm"
                    type="number"
                    min={1}
                    value={s.stressConstraint.max_von_mises ?? 180}
                    onChange={(e) =>
                      s.setStressConstraint({
                        max_von_mises: Math.max(1, Number(e.target.value) || 180),
                      })
                    }
                  />
                </div>
              )}

              <div className="flex gap-1.5 items-center pt-1">
                <HelpTip topic={t("zonesTitle")} text={t("helpPassiveZones")} />
                <NativeSelect
                  value={zoneType}
                  onChange={(e) => setZoneType(e.target.value as DesignZoneType)}
                  className="flex-1"
                  aria-label={t("zonesTitle")}
                >
                  <option value="passive_solid">Passive Solid (Keep)</option>
                  <option value="passive_void">Passive Void (Keep-out)</option>
                </NativeSelect>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!resolvedRegionId}
                  onClick={() => s.addDesignZone(resolvedRegionId, zoneType)}
                >
                  + Zone
                </Button>
              </div>
              {s.designZones.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {s.designZones.map((dz, i) => (
                    <Badge key={`${dz.region_id}-${i}`} variant="info">
                      <span>
                        {dz.zone_type === "passive_solid" ? "Solid" : "Void"}: {dz.region_id}
                      </span>
                      <button
                        type="button"
                        onClick={() => s.removeDesignZone(i)}
                        aria-label="Remove design zone"
                        className="ml-1 cursor-pointer"
                      >
                        ×
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </Card>

      {activeError && (
        <div role="alert" className="rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-400">
          {activeError.message}
        </div>
      )}

      {s.studyMode === "static_fem" && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="flex-1 text-xs"
              disabled={
                !activeMesh ||
                !activeGeometryId ||
                (s.supports.length === 0 &&
                  !(s.bandSection.enabled && s.bandSection.fixLowerCap) &&
                  !s.softSprings) ||
                s.loadCases.every((lc) => lc.loads.length === 0) ||
                convergenceMutation.isPending
              }
              onClick={() => {
                if (!activeMesh || !activeGeometryId) return;
                const matchedMat =
                  (materialsQuery.data ?? []).find((m) => m.id === s.materialPresetId) ?? null;
                const infillEst =
                  activeGeometry && matchedMat
                    ? computeInfillEstimate({
                        volume: activeGeometry.diagnostics.volume,
                        surfaceArea: activeGeometry.diagnostics.surface_area,
                        unitSystem: s.unitSystem,
                        densityKgM3: matchedMat.density_kg_m3,
                        youngsModulus: matchedMat.youngs_modulus,
                        yieldStrength: matchedMat.yield_strength,
                        infillPercent: s.infillPercent,
                        shellThicknessMm: s.shellThicknessMm,
                        pattern: s.infillPattern,
                      })
                    : null;
                void convergenceMutation.mutateAsync({
                  geometry_id: activeGeometryId,
                  unit_system: s.unitSystem,
                  material: {
                    preset_id: s.materialPresetId,
                    relative_density: s.infillPercent / 100,
                    shell_fraction: infillEst?.shellFraction ?? 0,
                    infill_pattern: s.infillPattern,
                  },
                  regions: s.regions.map(({ id, name, selector }) => ({
                    id,
                    name,
                    selector,
                  })),
                  supports: s.supports,
                  load_cases: s.loadCases,
                  element_type: activeMesh.element_type,
                  solver_kind: s.solverKind,
                  h8_formulation: s.h8Formulation,
                  section_band: compileSectionBand(
                    s.bandSection,
                    activeGeometry?.diagnostics.bounds ?? null,
                  ),
                  soft_springs: s.softSprings,
                  qualities: ["coarse", "medium", "fine"],
                });
              }}
              data-testid="study-convergence-btn"
            >
              <span>
                {convergenceMutation.isPending
                  ? t("convergenceRunning")
                  : t("convergenceBtn")}
              </span>
            </Button>
            <HelpTip topic={t("convergenceBtn")} text={t("helpConvergence")} />
          </div>
          {convergenceMutation.isError && (
            <div
              role="alert"
              className="rounded border border-red-500/40 bg-red-500/10 p-2 text-[10px] text-red-400"
            >
              {convergenceMutation.error.message}
            </div>
          )}
          {convergenceMutation.data && (
            <MeshConvergencePanel report={convergenceMutation.data} />
          )}
        </div>
      )}

      <div className="flex gap-2">
        <Button
          type="submit"
          className="flex-1"
          disabled={
            !activeMesh ||
            (s.supports.length === 0 &&
              !(s.bandSection.enabled && s.bandSection.fixLowerCap) &&
              !s.softSprings) ||
            s.loadCases.every((lc) => lc.loads.length === 0) ||
            femMutation.isPending ||
            topoptMutation.isPending
          }
          data-testid="run-study-btn"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("runStudy")}</span>
        </Button>

        {isRunning && activeJobId && (
          <Button
            variant="destructive"
            onClick={() => cancelMutation.mutate(activeJobId)}
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("cancelJob")}</span>
          </Button>
        )}
      </div>

      {activeJob && (
        <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-2.5 text-[11px] space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-mono-tech font-medium">
              {(liveStream.status ?? activeJob.status).toUpperCase()}
            </span>
            <span className="font-mono-tech text-[var(--text-muted)]">
              {Math.round((liveStream.progress || activeJob.progress) * 100)}%
            </span>
          </div>
          <progress
            value={liveStream.progress || activeJob.progress}
            max={1}
            className="h-1.5 w-full overflow-hidden rounded accent-[var(--accent-primary)]"
          />
          <p className="text-[var(--text-muted)] truncate">
            {liveStream.message || activeJob.message}
          </p>
        </div>
      )}
    </form>
  );
}
