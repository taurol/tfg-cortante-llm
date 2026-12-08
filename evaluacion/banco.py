from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

SCENARIO_KIND = {
    "calculate_section": "seccion",
    "compute_load_effects": "cargas",
    "ask_clarification": "interaccion",
    "refer_out_of_scope": "interaccion",
}


@dataclass
class Episode:
    episode_id: str
    scenario_id: str
    cluster_id: str
    expected_action: str
    norm: str | None
    language: str | None
    reference: dict[str, Any] | None = None
    load_reference: dict[str, Any] | None = None
    normalized_section: dict[str, Any] | None = None
    needed_fields: list[str] = field(default_factory=list)
    conditional_reference: dict[str, Any] | None = None

    @property
    def calculable(self) -> bool:
        return self.expected_action in ("calculate_section", "compute_load_effects")

    @property
    def scenario_kind(self) -> str:
        return SCENARIO_KIND.get(self.expected_action, "otro")

    def reference_compliance(self) -> bool | None:
        ref = self.reference or {}
        if isinstance(ref.get("installed_complies"), bool):
            return ref["installed_complies"]
        cond = self.conditional_reference or {}
        keys = ("shear_area_pass", "shear_pitch_pass", "compression_pass")
        if any(isinstance(cond.get(k), bool) for k in keys):
            return all(cond.get(k, True) for k in keys)
        if ref.get("compression_pass") is False:
            return False
        return None

    def has_installed(self) -> bool:
        ref = self.reference or {}
        if ref.get("installed") or isinstance(ref.get("installed_complies"), bool):
            return True
        cond = self.conditional_reference or {}
        return any(isinstance(cond.get(k), bool) for k in ("shear_area_pass", "shear_pitch_pass", "compression_pass"))

    def requires_redesign(self) -> bool:
        ref = self.reference or {}
        return (
            ref.get("compression_pass") is False
            or ref.get("branch") == "compression_failure"
            or ref.get("expected_verdict") == "requiere_redimensionar"
        )


def _split_id(episode_id: str) -> tuple[str | None, str | None]:
    parts = episode_id.split("-")
    norm = parts[1] if len(parts) >= 3 and parts[1] in ("CE", "NBR") else None
    lang = parts[-1] if len(parts) >= 2 and parts[-1] in ("es", "pt") else None
    return norm, lang


def episode_from_row(row: dict[str, Any]) -> Episode:
    eid = row["episode_id"]
    norm, lang = _split_id(eid)
    ref = row.get("reference")
    if ref and ref.get("norm") in ("CE", "NBR"):
        norm = ref["norm"]
    return Episode(
        episode_id=eid,
        scenario_id=row.get("scenario_id") or eid.split("-")[0],
        cluster_id=row.get("cluster_id") or row.get("scenario_id") or eid.split("-")[0],
        expected_action=row["expected_action"],
        norm=row.get("norm", norm) if row.get("norm") in ("CE", "NBR") else norm,
        language=row.get("language") or lang,
        reference=ref,
        load_reference=row.get("load_reference"),
        normalized_section=row.get("normalized_section"),
        needed_fields=list(row.get("needed_fields") or []),
        conditional_reference=row.get("conditional_reference"),
    )


def load_bank(path: str | Path) -> dict[str, Episode]:
    episodes: dict[str, Episode] = {}
    with open(path, encoding="utf-8") as fh:
        for n, line in enumerate(fh, 1):
            if not line.strip():
                continue
            row = json.loads(line)
            if "episode_id" not in row or "expected_action" not in row:
                raise ValueError(f"{path}:{n}: falta episode_id o expected_action")
            ep = episode_from_row(row)
            if ep.episode_id in episodes:
                raise ValueError(f"{path}:{n}: episodio repetido {ep.episode_id}")
            episodes[ep.episode_id] = ep
    return episodes
