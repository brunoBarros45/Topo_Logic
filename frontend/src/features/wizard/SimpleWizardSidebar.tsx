import { ArrowLeft, ArrowRight, Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Step1ModelMaterial } from "@/features/wizard/Step1ModelMaterial";
import { Step2FixedFaces } from "@/features/wizard/Step2FixedFaces";
import { Step3AppliedLoads } from "@/features/wizard/Step3AppliedLoads";
import { Step4CalculateResults } from "@/features/wizard/Step4CalculateResults";
import { useT } from "@/i18n/useT";
import { useStudyBuilderStore } from "@/stores/studyBuilderStore";
import { useWorkspaceStore, type WizardStep } from "@/stores/workspaceStore";

export function SimpleWizardSidebar() {
  const t = useT();
  const {
    wizardStep,
    activeGeometryId,
    activeMeshId,
    activeJobId,
    setWizardStep,
  } = useWorkspaceStore();
  const { supports, loadCases, bandSection, softSprings, setPickIntent } =
    useStudyBuilderStore();

  const stepDone: Record<WizardStep, boolean> = {
    1: Boolean(activeGeometryId && activeMeshId),
    2:
      supports.length > 0 ||
      (bandSection.enabled && bandSection.fixLowerCap) ||
      softSprings,
    3: loadCases.some((lc) => lc.loads.length > 0),
    4: Boolean(activeJobId),
  };

  const steps: { id: WizardStep; label: string }[] = [
    { id: 1, label: t("wizardStep1") },
    { id: 2, label: t("wizardStep2") },
    { id: 3, label: t("wizardStep3") },
    { id: 4, label: t("wizardStep4") },
  ];

  const goToStep = (next: WizardStep) => {
    setPickIntent(null);
    setWizardStep(next);
  };

  return (
    <div className="flex flex-col h-full min-h-0 p-2.5 gap-2.5">
      {/* 4-Step Progress Stepper */}
      <nav aria-label="Wizard steps" className="grid grid-cols-4 gap-1 shrink-0">
        {steps.map((st) => {
          const active = wizardStep === st.id;
          const done = stepDone[st.id];
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => goToStep(st.id)}
              data-testid={`wizard-step-${st.id}`}
              className={`flex flex-col items-center rounded-md border px-1 py-1.5 text-[10px] transition-colors cursor-pointer ${
                active
                  ? "border-[var(--accent-primary)] bg-sky-500/15 font-semibold text-[var(--text-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]"
              }`}
            >
              <span
                className={`mb-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] ${
                  done
                    ? "bg-emerald-500 text-slate-950 font-bold"
                    : active
                      ? "bg-[var(--accent-primary)] text-slate-950 font-bold"
                      : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                }`}
              >
                {done ? <Check className="h-2.5 w-2.5" aria-hidden="true" /> : st.id}
              </span>
              <span className="truncate w-full text-center">{st.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Step Content */}
      <div className="flex-1 overflow-y-auto cae-scroll pr-1">
        {wizardStep === 1 && <Step1ModelMaterial />}
        {wizardStep === 2 && <Step2FixedFaces />}
        {wizardStep === 3 && <Step3AppliedLoads />}
        {wizardStep === 4 && <Step4CalculateResults />}
      </div>

      {/* Back / Next Footer */}
      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-subtle)] shrink-0">
        <Button
          variant="outline"
          size="sm"
          disabled={wizardStep === 1}
          onClick={() => goToStep((wizardStep - 1) as WizardStep)}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Anterior</span>
        </Button>
        {wizardStep < 4 && (
          <Button
            variant="default"
            size="sm"
            onClick={() => goToStep((wizardStep + 1) as WizardStep)}
            data-testid="wizard-next-btn"
          >
            <span>Siguiente</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  );
}
