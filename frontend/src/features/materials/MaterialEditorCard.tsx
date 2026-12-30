import { Download, Save, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";

import type {
  CustomMaterialEntry,
  LayerOrientation,
  MaterialProvenance,
} from "@/api/types";
import { Button } from "@/components/ui/button";
import { HelpTip } from "@/components/ui/help-tip";
import { Input, Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/useT";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";

export function MaterialEditorCard() {
  const t = useT();
  const useCustomMaterial = useStudyBuilderStore((s) => s.useCustomMaterial);
  const customMaterial = useStudyBuilderStore((s) => s.customMaterial);
  const customMaterialsLibrary = useStudyBuilderStore((s) => s.customMaterialsLibrary);
  const orthotropy = useStudyBuilderStore((s) => s.orthotropy);
  const setUseCustomMaterial = useStudyBuilderStore((s) => s.setUseCustomMaterial);
  const setCustomMaterialField = useStudyBuilderStore((s) => s.setCustomMaterialField);
  const saveCustomMaterialToLibrary = useStudyBuilderStore(
    (s) => s.saveCustomMaterialToLibrary,
  );
  const loadCustomMaterialFromLibrary = useStudyBuilderStore(
    (s) => s.loadCustomMaterialFromLibrary,
  );
  const deleteCustomMaterialFromLibrary = useStudyBuilderStore(
    (s) => s.deleteCustomMaterialFromLibrary,
  );
  const importCustomMaterialsJson = useStudyBuilderStore(
    (s) => s.importCustomMaterialsJson,
  );
  const setOrthotropy = useStudyBuilderStore((s) => s.setOrthotropy);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleSave = () => {
    if (
      !customMaterial.name.trim() ||
      customMaterial.youngs_modulus <= 0 ||
      customMaterial.poissons_ratio < 0 ||
      customMaterial.poissons_ratio >= 0.5 ||
      customMaterial.yield_strength <= 0 ||
      customMaterial.density <= 0
    ) {
      setErrorMsg("Revisá los valores: E, límite elástico y densidad > 0; 0 ≤ ν < 0.5.");
      return;
    }
    setErrorMsg(null);
    saveCustomMaterialToLibrary();
  };

  const handleExport = () => {
    const payload = JSON.stringify(customMaterialsLibrary, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "topo_logic_materials.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      if (!Array.isArray(parsed)) {
        setErrorMsg("El JSON debe ser una lista de materiales.");
        return;
      }
      const valid = parsed.filter(
        (item): item is CustomMaterialEntry =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as CustomMaterialEntry).name === "string" &&
          typeof (item as CustomMaterialEntry).youngs_modulus === "number" &&
          typeof (item as CustomMaterialEntry).yield_strength === "number",
      );
      if (valid.length === 0) {
        setErrorMsg("No se encontraron materiales válidos en el archivo.");
        return;
      }
      setErrorMsg(null);
      importCustomMaterialsJson(valid);
    } catch {
      setErrorMsg("Error al leer el archivo JSON.");
    }
  };

  return (
    <div
      data-testid="material-editor-card"
      className="space-y-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5 text-[11px]"
    >
      {/* FDM Orthotropy */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 font-semibold">
            <span>{t("fdmOrthotropyTitle")}</span>
            <HelpTip topic={t("fdmOrthotropyTitle")} text={t("helpOrthotropy")} />
          </span>
          <Switch
            checked={orthotropy.enabled}
            onCheckedChange={(enabled) => setOrthotropy({ enabled })}
            aria-label={t("fdmOrthotropyTitle")}
            data-testid="fdm-orthotropy-toggle"
          />
        </div>

        {orthotropy.enabled && (
          <div className="grid grid-cols-2 gap-1.5 text-[10px] pt-1">
            <div>
              <Label className="mb-0.5 text-[10px]">{t("layerAxisLabel")}</Label>
              <NativeSelect
                value={orthotropy.layer_axis}
                onChange={(e) =>
                  setOrthotropy({ layer_axis: e.target.value as LayerOrientation })
                }
                className="h-6 text-[10px]"
              >
                <option value="Z">Z (Vertical)</option>
                <option value="X">X</option>
                <option value="Y">Y</option>
              </NativeSelect>
            </div>
            <div>
              <Label className="mb-0.5 text-[10px]">E⊥ / E∥</Label>
              <Input
                type="number"
                step="0.05"
                min="0.1"
                max="1.0"
                className="h-6 text-[10px]"
                value={orthotropy.e_interlayer_ratio}
                onChange={(e) =>
                  setOrthotropy({ e_interlayer_ratio: Number(e.target.value) || 0.65 })
                }
              />
            </div>
            <div>
              <Label className="mb-0.5 text-[10px]">G⊥ / G∥</Label>
              <Input
                type="number"
                step="0.05"
                min="0.1"
                max="1.0"
                className="h-6 text-[10px]"
                value={orthotropy.g_interlayer_ratio}
                onChange={(e) =>
                  setOrthotropy({ g_interlayer_ratio: Number(e.target.value) || 0.55 })
                }
              />
            </div>
            <div>
              <Label className="mb-0.5 text-[10px]">σ_layer / σ∥</Label>
              <Input
                type="number"
                step="0.05"
                min="0.1"
                max="1.0"
                className="h-6 text-[10px]"
                value={orthotropy.yield_interlayer_ratio}
                onChange={(e) =>
                  setOrthotropy({
                    yield_interlayer_ratio: Number(e.target.value) || 0.5,
                  })
                }
              />
            </div>
          </div>
        )}
      </div>

      {/* Custom Material Toggle & Editor */}
      <div className="border-t border-[var(--border-subtle)] pt-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">{t("customMaterialTitle")}</span>
          <Switch
            checked={useCustomMaterial}
            onCheckedChange={setUseCustomMaterial}
            aria-label={t("customMaterialTitle")}
            data-testid="custom-material-toggle"
          />
        </div>

        {useCustomMaterial && (
          <div className="space-y-1.5 text-[10px]">
            <div className="grid grid-cols-2 gap-1.5">
              <div className="col-span-2">
                <Label className="mb-0.5 text-[10px]">Nombre</Label>
                <Input
                  className="h-6 text-[10px]"
                  value={customMaterial.name}
                  onChange={(e) => setCustomMaterialField("name", e.target.value)}
                />
              </div>
              <div>
                <Label className="mb-0.5 text-[10px]">E (MPa)</Label>
                <Input
                  type="number"
                  step="any"
                  className="h-6 text-[10px]"
                  value={customMaterial.youngs_modulus}
                  onChange={(e) =>
                    setCustomMaterialField("youngs_modulus", Number(e.target.value))
                  }
                />
              </div>
              <div>
                <Label className="mb-0.5 text-[10px]">ν (Poisson)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="0.49"
                  className="h-6 text-[10px]"
                  value={customMaterial.poissons_ratio}
                  onChange={(e) =>
                    setCustomMaterialField("poissons_ratio", Number(e.target.value))
                  }
                />
              </div>
              <div>
                <Label className="mb-0.5 text-[10px]">σ_y (MPa)</Label>
                <Input
                  type="number"
                  step="any"
                  className="h-6 text-[10px]"
                  value={customMaterial.yield_strength}
                  onChange={(e) =>
                    setCustomMaterialField("yield_strength", Number(e.target.value))
                  }
                />
              </div>
              <div>
                <Label className="mb-0.5 text-[10px]">ρ (t/mm³)</Label>
                <Input
                  type="number"
                  step="any"
                  className="h-6 text-[10px]"
                  value={customMaterial.density}
                  onChange={(e) =>
                    setCustomMaterialField("density", Number(e.target.value))
                  }
                />
              </div>
              <div>
                <Label className="mb-0.5 text-[10px]">{t("provenanceLabel")}</Label>
                <NativeSelect
                  className="h-6 text-[10px]"
                  value={customMaterial.provenance}
                  onChange={(e) =>
                    setCustomMaterialField(
                      "provenance",
                      e.target.value as MaterialProvenance,
                    )
                  }
                >
                  <option value="catalog">Catalog</option>
                  <option value="measured">Measured</option>
                  <option value="estimated">Estimated</option>
                </NativeSelect>
              </div>
              <div>
                <Label className="mb-0.5 text-[10px]">{t("costPerKgLabel")}</Label>
                <Input
                  type="number"
                  step="0.1"
                  min="0.01"
                  className="h-6 text-[10px]"
                  value={customMaterial.cost_per_kg ?? ""}
                  onChange={(e) =>
                    setCustomMaterialField(
                      "cost_per_kg",
                      e.target.value ? Number(e.target.value) : null,
                    )
                  }
                />
              </div>
            </div>

            {errorMsg && <p className="text-red-400">{errorMsg}</p>}

            <div className="flex flex-wrap gap-1 pt-0.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-6 px-2 text-[10px]"
                onClick={handleSave}
              >
                <Save className="h-3 w-3" aria-hidden="true" />
                <span>{t("saveMaterialBtn")}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[10px]"
                onClick={handleExport}
                disabled={customMaterialsLibrary.length === 0}
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>{t("exportJsonBtn")}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[10px]"
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                <span>{t("importJsonBtn")}</span>
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".json"
                className="visually-hidden"
                onChange={(e) => {
                  void handleImport(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>

            {customMaterialsLibrary.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-[var(--border-subtle)]">
                {customMaterialsLibrary.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-1.5 py-1"
                  >
                    <button
                      type="button"
                      className="text-left truncate flex-1 hover:text-sky-300 cursor-pointer"
                      onClick={() => loadCustomMaterialFromLibrary(entry.id)}
                    >
                      {entry.name} ({entry.provenance})
                    </button>
                    <button
                      type="button"
                      aria-label="Delete custom material"
                      className="text-red-400 hover:text-red-300 cursor-pointer"
                      onClick={() => deleteCustomMaterialFromLibrary(entry.id)}
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
