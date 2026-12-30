"""Isotropic linear-elastic material definitions and engineering presets."""

from __future__ import annotations

import math
from dataclasses import dataclass
from enum import StrEnum

from topo_logic.domain.exceptions import DomainValidationError
from topo_logic.domain.units import UnitSystem

_MPA_TO_PA = 1e6
_TONNE_PER_MM3_TO_KG_PER_M3 = 1e12


class InfillPattern(StrEnum):
    """3D-printing internal infill topology for cellular homogenization."""

    GYROID = "gyroid"
    GRID = "grid"
    HONEYCOMB = "honeycomb"


class MaterialProvenance(StrEnum):
    """Origin/confidence tag for material constitutive properties."""

    CATALOG = "catalog"
    MEASURED = "measured"
    ESTIMATED = "estimated"


class LayerOrientation(StrEnum):
    """Build-plate normal axis along which FDM layers are stacked."""

    X = "X"
    Y = "Y"
    Z = "Z"


@dataclass(frozen=True)
class FdmOrthotropyConfig:
    """Transversely isotropic FDM layer-anisotropy scaling factors."""

    enabled: bool = False
    layer_axis: LayerOrientation = LayerOrientation.Z
    e_interlayer_ratio: float = 0.65
    g_interlayer_ratio: float = 0.55
    yield_interlayer_ratio: float = 0.50

    def __post_init__(self) -> None:
        for name, val in (
            ("e_interlayer_ratio", self.e_interlayer_ratio),
            ("g_interlayer_ratio", self.g_interlayer_ratio),
            ("yield_interlayer_ratio", self.yield_interlayer_ratio),
        ):
            if not math.isfinite(val) or not (0.1 <= val <= 1.0):
                raise DomainValidationError(
                    f"FdmOrthotropyConfig {name} must be finite within [0.1, 1.0].",
                    details={name: val},
                )


INFILL_EXPONENTS: dict[InfillPattern, tuple[float, float]] = {
    InfillPattern.GYROID: (2.00, 1.50),
    InfillPattern.GRID: (2.15, 1.60),
    InfillPattern.HONEYCOMB: (1.85, 1.45),
}


@dataclass(frozen=True)
class IsotropicMaterial:
    """Linear-elastic material (isotropic or transversely isotropic FDM) in explicit units."""

    name: str
    youngs_modulus: float
    poissons_ratio: float
    yield_strength: float
    density: float
    unit_system: UnitSystem = UnitSystem.MM_N_MPA
    provenance: MaterialProvenance = MaterialProvenance.CATALOG
    cost_per_kg: float | None = None
    fatigue_endurance_limit: float | None = None
    fatigue_basquin_slope: float | None = None
    orthotropy: FdmOrthotropyConfig | None = None

    def __post_init__(self) -> None:
        if not self.name.strip():
            raise DomainValidationError("Material name must not be empty.")
        if not math.isfinite(self.youngs_modulus) or self.youngs_modulus <= 0.0:
            raise DomainValidationError(
                "Young's modulus must be finite and strictly positive.",
                details={"youngs_modulus": self.youngs_modulus},
            )
        if not math.isfinite(self.poissons_ratio) or not (0.0 <= self.poissons_ratio < 0.5):
            raise DomainValidationError(
                "Poisson's ratio must satisfy 0.0 <= nu < 0.5 for isotropic stability.",
                details={"poissons_ratio": self.poissons_ratio},
            )
        if not math.isfinite(self.yield_strength) or self.yield_strength <= 0.0:
            raise DomainValidationError(
                "Yield strength must be finite and strictly positive.",
                details={"yield_strength": self.yield_strength},
            )
        if not math.isfinite(self.density) or self.density <= 0.0:
            raise DomainValidationError(
                "Density must be finite and strictly positive.",
                details={"density": self.density},
            )
        if self.cost_per_kg is not None and (
            not math.isfinite(self.cost_per_kg) or self.cost_per_kg <= 0.0
        ):
            raise DomainValidationError(
                "cost_per_kg must be finite and strictly positive when provided.",
                details={"cost_per_kg": self.cost_per_kg},
            )
        if self.fatigue_endurance_limit is not None and (
            not math.isfinite(self.fatigue_endurance_limit)
            or self.fatigue_endurance_limit <= 0.0
        ):
            raise DomainValidationError(
                "fatigue_endurance_limit must be finite and strictly positive when provided.",
                details={"fatigue_endurance_limit": self.fatigue_endurance_limit},
            )
        if self.fatigue_basquin_slope is not None and (
            not math.isfinite(self.fatigue_basquin_slope) or self.fatigue_basquin_slope >= 0.0
        ):
            raise DomainValidationError(
                "fatigue_basquin_slope must be finite and strictly negative when provided.",
                details={"fatigue_basquin_slope": self.fatigue_basquin_slope},
            )

    def to_unit_system(self, target: UnitSystem) -> IsotropicMaterial:
        """Convert material constants cleanly between MM_N_MPA and M_N_PA."""
        if self.unit_system is target:
            return self

        if self.unit_system is UnitSystem.MM_N_MPA and target is UnitSystem.M_N_PA:
            stress_factor = _MPA_TO_PA
            density_factor = _TONNE_PER_MM3_TO_KG_PER_M3
        else:
            stress_factor = 1.0 / _MPA_TO_PA
            density_factor = 1.0 / _TONNE_PER_MM3_TO_KG_PER_M3

        return IsotropicMaterial(
            name=self.name,
            youngs_modulus=self.youngs_modulus * stress_factor,
            poissons_ratio=self.poissons_ratio,
            yield_strength=self.yield_strength * stress_factor,
            density=self.density * density_factor,
            unit_system=target,
            provenance=self.provenance,
            cost_per_kg=self.cost_per_kg,
            fatigue_endurance_limit=(
                self.fatigue_endurance_limit * stress_factor
                if self.fatigue_endurance_limit is not None
                else None
            ),
            fatigue_basquin_slope=self.fatigue_basquin_slope,
            orthotropy=self.orthotropy,
        )

    def with_infill(
        self,
        relative_density: float,
        pattern: InfillPattern = InfillPattern.GYROID,
        *,
        shell_fraction: float = 0.0,
    ) -> IsotropicMaterial:
        """Apply Gibson-Ashby scaling + 3D Hashin-Shtrikman shell/core homogenization."""
        if (
            not math.isfinite(relative_density)
            or relative_density < 0.05
            or relative_density > 1.0
        ):
            raise DomainValidationError(
                "relative_density must be within [0.05, 1.0].",
                details={"relative_density": relative_density},
            )
        if not math.isfinite(shell_fraction) or shell_fraction < 0.0 or shell_fraction > 1.0:
            raise DomainValidationError(
                "shell_fraction must be within [0.0, 1.0].",
                details={"shell_fraction": shell_fraction},
            )
        if relative_density >= 0.9999 or shell_fraction >= 0.9999:
            return self

        n_e, n_sigma = INFILL_EXPONENTS[pattern]
        e_core = self.youngs_modulus * (relative_density**n_e)
        if shell_fraction > 0.0:
            alpha = (self.youngs_modulus - e_core) / (self.youngs_modulus + 2.0 * e_core)
            e_eff = (
                e_core
                * (1.0 + 2.0 * shell_fraction * alpha)
                / (1.0 - shell_fraction * alpha)
            )
        else:
            e_eff = e_core

        rho_struct = (e_eff / self.youngs_modulus) ** (1.0 / n_e)
        sigma_eff = self.yield_strength * (rho_struct**n_sigma)
        rho_mass = shell_fraction + (1.0 - shell_fraction) * relative_density

        pct_label = round(relative_density * 100)
        return IsotropicMaterial(
            name=f"{self.name} ({pct_label}% {pattern.value})",
            youngs_modulus=e_eff,
            poissons_ratio=self.poissons_ratio,
            yield_strength=sigma_eff,
            density=self.density * rho_mass,
            unit_system=self.unit_system,
            provenance=self.provenance,
            cost_per_kg=self.cost_per_kg,
            fatigue_endurance_limit=(
                self.fatigue_endurance_limit * (rho_struct**n_sigma)
                if self.fatigue_endurance_limit is not None
                else None
            ),
            fatigue_basquin_slope=self.fatigue_basquin_slope,
            orthotropy=self.orthotropy,
        )


MATERIAL_PRESETS_MM: dict[str, IsotropicMaterial] = {
    "steel_aisi_1020": IsotropicMaterial(
        name="Steel AISI 1020",
        youngs_modulus=205_000.0,
        poissons_ratio=0.29,
        yield_strength=350.0,
        density=7.87e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.CATALOG,
        cost_per_kg=1.8,
        fatigue_endurance_limit=190.0,
        fatigue_basquin_slope=-0.085,
    ),
    "aluminum_6061_t6": IsotropicMaterial(
        name="Aluminum 6061-T6",
        youngs_modulus=68_900.0,
        poissons_ratio=0.33,
        yield_strength=276.0,
        density=2.70e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.CATALOG,
        cost_per_kg=4.2,
        fatigue_endurance_limit=96.5,
        fatigue_basquin_slope=-0.095,
    ),
    "aluminum_7075_t6": IsotropicMaterial(
        name="Aluminum 7075-T6",
        youngs_modulus=71_700.0,
        poissons_ratio=0.33,
        yield_strength=503.0,
        density=2.81e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.CATALOG,
        cost_per_kg=7.5,
        fatigue_endurance_limit=159.0,
        fatigue_basquin_slope=-0.095,
    ),
    "stainless_304": IsotropicMaterial(
        name="Stainless Steel 304",
        youngs_modulus=193_000.0,
        poissons_ratio=0.29,
        yield_strength=215.0,
        density=8.00e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.CATALOG,
        cost_per_kg=4.5,
        fatigue_endurance_limit=240.0,
        fatigue_basquin_slope=-0.08,
    ),
    "titanium_ti6al4v": IsotropicMaterial(
        name="Titanium Ti-6Al-4V",
        youngs_modulus=113_800.0,
        poissons_ratio=0.34,
        yield_strength=880.0,
        density=4.43e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.CATALOG,
        cost_per_kg=38.0,
        fatigue_endurance_limit=510.0,
        fatigue_basquin_slope=-0.075,
    ),
    "pla_generic": IsotropicMaterial(
        name="PLA (Generic FDM)",
        youngs_modulus=3_200.0,
        poissons_ratio=0.36,
        yield_strength=50.0,
        density=1.24e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.ESTIMATED,
        cost_per_kg=22.0,
        fatigue_endurance_limit=18.0,
        fatigue_basquin_slope=-0.09,
    ),
    "petg_generic": IsotropicMaterial(
        name="PETG (Generic FDM)",
        youngs_modulus=2_100.0,
        poissons_ratio=0.38,
        yield_strength=45.0,
        density=1.27e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.ESTIMATED,
        cost_per_kg=20.0,
        fatigue_endurance_limit=16.0,
        fatigue_basquin_slope=-0.09,
    ),
    "abs_generic": IsotropicMaterial(
        name="ABS (Generic FDM)",
        youngs_modulus=2_200.0,
        poissons_ratio=0.35,
        yield_strength=40.0,
        density=1.04e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.ESTIMATED,
        cost_per_kg=24.0,
        fatigue_endurance_limit=14.0,
        fatigue_basquin_slope=-0.09,
    ),
    "asa_generic": IsotropicMaterial(
        name="ASA (Generic FDM)",
        youngs_modulus=2_100.0,
        poissons_ratio=0.36,
        yield_strength=42.0,
        density=1.07e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.ESTIMATED,
        cost_per_kg=30.0,
        fatigue_endurance_limit=15.0,
        fatigue_basquin_slope=-0.09,
    ),
    "nylon_pa12": IsotropicMaterial(
        name="Nylon PA12",
        youngs_modulus=1_800.0,
        poissons_ratio=0.39,
        yield_strength=48.0,
        density=1.01e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.CATALOG,
        cost_per_kg=65.0,
        fatigue_endurance_limit=18.0,
        fatigue_basquin_slope=-0.085,
    ),
    "petg_cf": IsotropicMaterial(
        name="PETG-CF (Carbon Fiber FDM)",
        youngs_modulus=4_800.0,
        poissons_ratio=0.34,
        yield_strength=62.0,
        density=1.30e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.ESTIMATED,
        cost_per_kg=55.0,
        fatigue_endurance_limit=24.0,
        fatigue_basquin_slope=-0.08,
    ),
    "tough_resin_sla": IsotropicMaterial(
        name="Tough Resin (SLA)",
        youngs_modulus=2_700.0,
        poissons_ratio=0.37,
        yield_strength=55.0,
        density=1.18e-9,
        unit_system=UnitSystem.MM_N_MPA,
        provenance=MaterialProvenance.CATALOG,
        cost_per_kg=95.0,
        fatigue_endurance_limit=18.0,
        fatigue_basquin_slope=-0.095,
    ),
}
