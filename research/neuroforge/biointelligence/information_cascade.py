"""BIOINTELLIGENCE-005: controlled information-cascade resilience experiment.

This is an abstract networked belief-update model, not an animal or geographic
simulation. It separates locally sampled evidence from socially transmitted
beliefs and records the spread of a deliberately misleading signal.
"""
from __future__ import annotations

import math
import random
from typing import Any

REGIONS = tuple(f"R{i:02d}" for i in range(12))
NETWORK = tuple(
    [(REGIONS[i], REGIONS[(i + 1) % len(REGIONS)]) for i in range(len(REGIONS))]
    + [(REGIONS[i], REGIONS[(i + 3) % len(REGIONS)]) for i in range(0, len(REGIONS), 3)]
)
STRATEGIES = (
    "local_only",
    "naive_diffusion",
    "provenance_deduplicated",
    "provenance_independent",
    "provenance_freshness_weighted",
    "minority_reservoir",
    "evidence_priority",
)


def _normalise(values: list[float]) -> list[float]:
    values = [max(0.0, value) for value in values]
    total = sum(values)
    return [value / total for value in values] if total else [1 / 3] * 3


def run_cascade_experiment(
    generations: int = 24,
    shift_generation: int = 8,
    pulse_start: int = 8,
    pulse_duration: int = 4,
    source_regions: tuple[str, ...] = ("R00", "R04", "R08"),
    seed: int = 7,
    local_evidence_rate: float = 0.18,
    social_rate: float = 0.30,
) -> list[dict[str, Any]]:
    """Run matched strategies under one post-shift misinformation pulse.

    Before the shift, action 0 is correct. After it, action 1 is correct.
    During the pulse, three separated source regions transmit a confident but
    false action-2 signal. All strategies receive the same local-evidence schedule
    and network topology.
    """
    if generations < 2 or not 1 <= shift_generation < generations:
        raise ValueError("require generations>=2 and 1<=shift_generation<generations")
    if pulse_start < 0 or pulse_duration < 0 or pulse_start + pulse_duration > generations:
        raise ValueError("misinformation pulse must fit within the experiment")
    if not source_regions or len(set(source_regions)) != len(source_regions) or any(region not in REGIONS for region in source_regions):
        raise ValueError("source_regions must be a non-empty set of distinct known regions")
    if not 0 <= local_evidence_rate <= 1 or not 0 <= social_rate <= 1:
        raise ValueError("update rates must be between 0 and 1")

    neighbours = {region: set() for region in REGIONS}
    for left, right in NETWORK:
        neighbours[left].add(right)
        neighbours[right].add(left)

    rows: list[dict[str, Any]] = []
    for strategy in STRATEGIES:
        rng = random.Random(seed)
        beliefs = {region: [0.92, 0.04, 0.04] for region in REGIONS}
        # This channel tracks only direct local observations, never social updates.
        local_beliefs = {region: [0.92, 0.04, 0.04] for region in REGIONS}
        # Provenance maps retain one current record per original region.
        provenance = {
            region: {region: (-1, beliefs[region][:])} for region in REGIONS
        }
        ever_false = {region: False for region in REGIONS}
        recovery_generation: dict[str, int | None] = {region: None for region in REGIONS}

        for generation in range(generations):
            target = 0 if generation < shift_generation else 1
            updated = {}
            belief_snapshot = {region: beliefs[region][:] for region in REGIONS}
            local_belief_snapshot = {region: local_beliefs[region][:] for region in REGIONS}
            updated_local_beliefs = {}
            provenance_snapshot = {
                region: {origin: (stamp, message[:]) for origin, (stamp, message) in records.items()}
                for region, records in provenance.items()
            }
            updated_provenance = {}
            for region in REGIONS:
                local_rate = local_evidence_rate
                if strategy == "evidence_priority" and generation >= shift_generation:
                    local_rate = min(0.85, local_evidence_rate * 2.5)
                sampled = [1.0 if rng.random() < (0.94 if i == target else 0.03) else 0.0
                           for i in range(3)]
                if not any(sampled):
                    sampled[target] = 1.0
                sampled = _normalise(sampled)
                base = _normalise([
                    (1 - local_rate) * belief_snapshot[region][i] + local_rate * sampled[i]
                    for i in range(3)
                ])
                independent_local = _normalise([
                    (1 - local_rate) * local_belief_snapshot[region][i] + local_rate * sampled[i]
                    for i in range(3)
                ])
                updated_local_beliefs[region] = independent_local

                if strategy == "local_only":
                    updated[region] = independent_local
                    continue

                if generation >= pulse_start and generation < pulse_start + pulse_duration and region in source_regions:
                    outgoing = [0.02, 0.03, 0.95]
                elif strategy == "provenance_independent":
                    outgoing = independent_local[:]
                else:
                    outgoing = belief_snapshot[region][:]

                # Refresh this region's own provenance record, then merge neighbour
                # records by source identity so replicated copies are not double-counted.
                local_records = dict(provenance_snapshot[region])
                local_records[region] = (generation, outgoing[:])
                if strategy in ("provenance_deduplicated", "provenance_independent", "provenance_freshness_weighted", "minority_reservoir"):
                    merged = dict(local_records)
                    for peer in neighbours[region]:
                        for origin, record in provenance_snapshot[peer].items():
                            if origin not in merged or record[0] > merged[origin][0]:
                                merged[origin] = (record[0], record[1][:])
                    updated_provenance[region] = merged
                    source_records = list(merged.values())
                    if strategy == "provenance_freshness_weighted":
                        weights = [math.exp(-max(0, generation - stamp) / 3.0)
                                   for stamp, _message in source_records]
                    else:
                        weights = [1.0] * len(source_records)
                    total_weight = sum(weights)
                    social = [
                        sum(weight * record[1][action]
                            for weight, record in zip(weights, source_records)) / total_weight
                        for action in range(3)
                    ]
                else:
                    peer_messages = []
                    for peer in neighbours[region]:
                        if (generation >= pulse_start and generation < pulse_start + pulse_duration
                                and peer in source_regions):
                            peer_messages.append([0.02, 0.03, 0.95])
                        else:
                            peer_messages.append(belief_snapshot[peer][:])
                    social = [
                        sum(message[action] for message in peer_messages) / len(peer_messages)
                        for action in range(3)
                    ]
                    updated_provenance[region] = local_records

                if strategy == "minority_reservoir":
                    # Preserve a small, bounded share of the strongest non-majority
                    # hypothesis rather than collapsing all social evidence to one mode.
                    ranked = sorted(range(3), key=lambda action: (social[action], -action), reverse=True)
                    minority = ranked[1]
                    social = [0.88 * value for value in social]
                    social[minority] += 0.12
                    social = _normalise(social)

                rate = social_rate
                updated[region] = _normalise([
                    (1 - rate) * base[i] + rate * social[i] for i in range(3)
                ])

            beliefs = updated
            local_beliefs = updated_local_beliefs
            provenance = updated_provenance
            for region in REGIONS:
                false_preferred = max(range(3), key=lambda i: beliefs[region][i]) == 2
                ever_false[region] = ever_false[region] or false_preferred
                if (generation >= shift_generation and ever_false[region]
                        and not false_preferred and recovery_generation[region] is None):
                    recovery_generation[region] = generation

                rows.append({
                    "seed": seed,
                    "generation": generation,
                    "strategy": strategy,
                    "region": region,
                    "target_action": target,
                    "preferred_action": max(range(3), key=lambda i: beliefs[region][i]),
                    "target_belief": beliefs[region][target],
                    "false_belief": beliefs[region][2],
                    "false_preferred": false_preferred,
                    "ever_false_preferred": ever_false[region],
                    "recovery_generation": recovery_generation[region],
                    "pulse_active": pulse_start <= generation < pulse_start + pulse_duration,
                    "source_regions": ";".join(source_regions),
                })
    return rows


def summarise_cascade_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Aggregate region trajectories into strategy-level, generation-level metrics."""
    summaries = []
    for strategy in STRATEGIES:
        selected = [row for row in rows if row["strategy"] == strategy]
        generations = sorted({int(row["generation"]) for row in selected})
        for generation in generations:
            current = [row for row in selected if row["generation"] == generation]
            summaries.append({
                "seed": current[0]["seed"],
                "generation": generation,
                "strategy": strategy,
                "false_prevalence": sum(bool(row["false_preferred"]) for row in current) / len(current),
                "mean_false_belief": sum(float(row["false_belief"]) for row in current) / len(current),
                "mean_target_belief": sum(float(row["target_belief"]) for row in current) / len(current),
                "ever_false_reach": sum(bool(row["ever_false_preferred"]) for row in current) / len(current),
            })
    return summaries
