"""BIOINTELLIGENCE-002/003: global multi-region learning experiments.

Named regions and routes are abstract simulation nodes, not calibrated
geographic or ecological datasets.
"""
from __future__ import annotations

import math
import random
from typing import Any

from generational_ecosystem import Agent

ENVIRONMENTS = {
    "coastal": (0.78, 0.42, 0.25),
    "forest": (0.30, 0.76, 0.40),
    "grassland": (0.38, 0.32, 0.80),
}
GLOBAL_REGIONS = {
    "North_America_West": "coastal",
    "North_America_East": "forest",
    "South_America_North": "forest",
    "South_America_South": "grassland",
    "Europe_North": "forest",
    "Europe_South": "coastal",
    "Africa_West": "grassland",
    "Africa_East": "grassland",
    "Asia_South": "forest",
    "Asia_East": "coastal",
    "Asia_Central": "grassland",
    "Oceania": "coastal",
}
ROUTES = (
    ("North_America_West", "North_America_East"),
    ("North_America_East", "South_America_North"),
    ("South_America_North", "South_America_South"),
    ("North_America_East", "Europe_North"),
    ("Europe_North", "Europe_South"),
    ("Europe_North", "Africa_West"),
    ("Europe_South", "Africa_West"),
    ("Africa_West", "Africa_East"),
    ("Africa_East", "Asia_South"),
    ("Asia_South", "Asia_East"),
    ("Asia_Central", "Asia_East"),
    ("Asia_Central", "Europe_North"),
    ("Asia_East", "Oceania"),
    ("South_America_South", "Oceania"),
)

# Alternative balanced assignments test sensitivity to the abstract region map.
_sorted_regions = tuple(sorted(GLOBAL_REGIONS))
_clustered_labels = ("coastal",) * 4 + ("forest",) * 4 + ("grassland",) * 4
_shuffled_labels = list(_clustered_labels)
random.Random(20270102).shuffle(_shuffled_labels)
ENVIRONMENT_MAPS = {
    "canonical": dict(GLOBAL_REGIONS),
    "clustered": dict(zip(_sorted_regions, _clustered_labels)),
    "shuffled": dict(zip(_sorted_regions, _shuffled_labels)),
}


def _rewards(region: str, generation: int, shift_generation: int,
             environment_map: str = "canonical") -> tuple[float, ...]:
    base = ENVIRONMENTS[ENVIRONMENT_MAPS[environment_map][region]]
    if generation < shift_generation:
        return base
    cycle = 1 + ((generation - shift_generation) // max(1, shift_generation))
    shift = cycle % len(base)
    return tuple(base[(i - shift) % len(base)] for i in range(len(base)))


def run_global_experiment(
    generations: int = 30,
    population_per_region: int = 12,
    episodes_per_agent: int = 20,
    seed: int = 7,
    shift_generation: int = 15,
    migration_fraction: float = 0.2,
    epsilon: float = 0.15,
    environment_map: str = "canonical",
) -> list[dict[str, Any]]:
    """Compare isolation, migration, communication topology, noise and trust."""
    if generations < 1 or population_per_region < 2 or episodes_per_agent < 1:
        raise ValueError("generations>=1, population_per_region>=2 and episodes_per_agent>=1 required")
    if not 0 <= migration_fraction <= 1 or not 0 <= epsilon <= 1:
        raise ValueError("migration_fraction and epsilon must be between 0 and 1")
    if environment_map not in ENVIRONMENT_MAPS:
        raise ValueError("environment_map must be one of: " + ", ".join(ENVIRONMENT_MAPS))
    regions = tuple(GLOBAL_REGIONS)
    adjacency = {region: [] for region in regions}
    for left, right in ROUTES:
        adjacency[left].append(right)
        adjacency[right].append(left)
    if any(not neighbours for neighbours in adjacency.values()):
        raise ValueError("every region must have at least one route")

    strategies = (
        "global_isolated",
        "global_migration_reset",
        "global_migration_memory",
        "global_communication",
        "global_broadcast",
        "global_random_peer",
        "global_bandwidth_limited",
        "global_adaptive_similarity",
        "global_adaptive_diversity",
        "global_noisy_communication",
        "global_selective_trust",
        "global_entropy_guard",
    )
    rows: list[dict[str, Any]] = []
    for strategy in strategies:
        rng = random.Random(seed)
        communication_rng = random.Random(seed + 1_000_003)
        populations = {
            region: [Agent.born(None) for _ in range(population_per_region)]
            for region in regions
        }
        for generation in range(generations):
            for region in regions:
                rewards = _rewards(region, generation, shift_generation, environment_map)
                current = []
                optimal = max(range(3), key=lambda i: rewards[i])
                for agent in populations[region]:
                    old_reward, old_episodes = agent.total_reward, agent.episodes
                    agent.learn(rewards, episodes_per_agent, epsilon, rng)
                    current.append((agent.total_reward - old_reward) /
                                   (agent.episodes - old_episodes))
                preferred_counts = [
                    sum(agent.preferred_action == action for agent in populations[region])
                    for action in range(3)
                ]
                probabilities = [count / len(populations[region]) for count in preferred_counts]
                preferred_entropy = -sum(p * math.log(p) for p in probabilities if p > 0) / math.log(3)
                rows.append({
                    "generation": generation, "strategy": strategy,
                    "region": region, "environment": ENVIRONMENT_MAPS[environment_map][region],
                    "environment_map": environment_map,
                    "mean_reward": sum(current) / len(current),
                    "optimal_action_rate": sum(a.preferred_action == optimal
                                               for a in populations[region]) / len(populations[region]),
                    "distinct_preferred_actions": sum(count > 0 for count in preferred_counts),
                    "preferred_action_entropy": preferred_entropy,
                    "population": len(populations[region]),
                    "episodes": len(populations[region]) * episodes_per_agent,
                    "environment_shifted": generation >= shift_generation,
                })

            communication_strategies = (
                "global_communication", "global_broadcast", "global_random_peer",
                "global_bandwidth_limited", "global_adaptive_similarity",
                "global_adaptive_diversity", "global_noisy_communication", "global_selective_trust",
                "global_entropy_guard",
            )
            if strategy in communication_strategies:
                # Simultaneous snapshots prevent region-order effects.
                snapshots = {
                    region: tuple(
                        sum(agent.values[action] for agent in populations[region]) /
                        len(populations[region]) for action in range(3)
                    )
                    for region in regions
                }
                for region in regions:
                    if strategy == "global_broadcast":
                        peers = [peer for peer in regions if peer != region]
                    elif strategy == "global_random_peer":
                        peers = communication_rng.sample(
                            [peer for peer in regions if peer != region],
                            k=min(3, len(regions) - 1),
                        )
                    elif strategy == "global_bandwidth_limited":
                        peers = [communication_rng.choice(adjacency[region])]
                    elif strategy in ("global_adaptive_similarity", "global_adaptive_diversity"):
                        distances = {
                            peer: sum(abs(snapshots[region][action] - snapshots[peer][action])
                                      for action in range(3))
                            for peer in regions if peer != region
                        }
                        reverse = strategy == "global_adaptive_diversity"
                        peers = sorted(distances, key=lambda peer: (
                            -distances[peer] if reverse else distances[peer], peer
                        ))[:3]
                    else:
                        peers = adjacency[region]
                    message = [
                        sum(snapshots[peer][action] for peer in peers) / len(peers)
                        for action in range(3)
                    ]
                    if strategy == "global_noisy_communication":
                        message = [value + communication_rng.gauss(0.0, 0.15)
                                   for value in message]
                    for agent in populations[region]:
                        weight = 0.25
                        if strategy == "global_selective_trust":
                            disagreement = sum(
                                abs(agent.values[action] - message[action])
                                for action in range(3)
                            ) / 3
                            weight *= 1.0 / (1.0 + disagreement)
                        if strategy == "global_entropy_guard":
                            counts = [
                                sum(peer_agent.preferred_action == action
                                    for peer_agent in populations[region])
                                for action in range(3)
                            ]
                            probabilities = [count / len(populations[region]) for count in counts]
                            local_entropy = -sum(
                                probability * math.log(probability)
                                for probability in probabilities if probability > 0
                            ) / math.log(3)
                            weight *= min(1.0, local_entropy / 0.35)
                        agent.values = [
                            (1.0 - weight) * agent.values[action] + weight * message[action]
                            for action in range(3)
                        ]

            if strategy in ("global_migration_reset", "global_migration_memory") and migration_fraction:
                count = min(population_per_region - 1,
                            max(1, round(population_per_region * migration_fraction)))
                outgoing = {region: populations[region][-count:] for region in regions}
                for region in regions:
                    populations[region] = populations[region][:-count]
                for origin in regions:
                    for migrant in outgoing[origin]:
                        destination = rng.choice(adjacency[origin])
                        if strategy == "global_migration_reset":
                            migrant.values = [0.0, 0.0, 0.0]
                            migrant.counts = [0, 0, 0]
                            migrant.total_reward = 0.0
                            migrant.episodes = 0
                        populations[destination].append(migrant)
                for region in regions:
                    if len(populations[region]) > population_per_region:
                        populations[region] = rng.sample(populations[region], population_per_region)
                    while len(populations[region]) < population_per_region:
                        populations[region].append(Agent.born(None))
    return rows
