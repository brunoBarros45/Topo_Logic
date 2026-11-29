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


INFILL_EXPONENTS: dict[InfillPattern, tuple[float, float]] = {
    InfillPattern.GYROID: (2.00, 1.50),
    InfillPattern.GRID: (2.15, 1.60),
    InfillPattern.HONEYCOMB: (1.85, 1.45),
}


@dataclass(frozen=True)
class IsotropicMaterial:
    """Linear-elastic isotropic material parameterized in an explicit unit system."""

    name: str
    youngs_modulus: float
    poissons_ratio: float
    yield_strength: float
    density: float
    unit_system: UnitSystem = UnitSystem.MM_N_MPA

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
        )


MATERIAL_PRESETS_MM: dict[str, IsotropicMaterial] = {
    "steel_aisi_1020": IsotropicMaterial(
        name="Steel AISI 1020",
        youngs_modulus=205_000.0,
        poissons_ratio=0.29,
        yield_strength=350.0,
        density=7.87e-9,
        unit_system=UnitSystem.MM_N_MPA,
    ),
    "aluminum_6061_t6": IsotropicMaterial(
        name="Aluminum 6061-T6",
        youngs_modulus=68_900.0,
        poissons_ratio=0.33,
        yield_strength=276.0,
        density=2.70e-9,
        unit_system=UnitSystem.MM_N_MPA,
    ),
    "titanium_ti6al4v": IsotropicMaterial(
        name="Titanium Ti-6Al-4V",
        youngs_modulus=113_800.0,
        poissons_ratio=0.34,
        yield_strength=880.0,
        density=4.43e-9,
        unit_system=UnitSystem.MM_N_MPA,
    ),
    "pla_generic": IsotropicMaterial(
        name="PLA (Generic FDM)",
        youngs_modulus=3_200.0,
        poissons_ratio=0.36,
        yield_strength=50.0,
        density=1.24e-9,
        unit_system=UnitSystem.MM_N_MPA,
    ),
    "petg_generic": IsotropicMaterial(
        name="PETG (Generic FDM)",
        youngs_modulus=2_100.0,
        poissons_ratio=0.38,
        yield_strength=45.0,
        density=1.27e-9,
        unit_system=UnitSystem.MM_N_MPA,
    ),
}
