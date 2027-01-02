"""BIOINTELLIGENCE-002: global multi-region migration experiment.

The named regions are abstract simulation nodes, not calibrated geographic or
ecological datasets. Routes are a small illustrative network; no real animal
migration paths or human populations are modelled.
"""
from __future__ import annotations

import random
from typing import Any

from generational_ecosystem import Agent

# Abstract reward profiles: each region belongs to one of three environments.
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
# Undirected, illustrative inter-region routes. The graph is deliberately
# abstract: edges are not claims about feasible real-world travel corridors.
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


def _rewards(region: str, generation: int, shift_generation: int) -> tuple[float, ...]:
    base = ENVIRONMENTS[GLOBAL_REGIONS[region]]
    if generation < shift_generation:
        return base
    # A recurring environmental change tests adaptation rather than one fixed event.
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
) -> list[dict[str, Any]]:
    """Compare global isolation, migration with reset, and memory-carrying migration."""
    if generations < 1 or population_per_region < 2 or episodes_per_agent < 1:
        raise ValueError("generations>=1, population_per_region>=2 and episodes_per_agent>=1 required")
    if not 0 <= migration_fraction <= 1 or not 0 <= epsilon <= 1:
        raise ValueError("migration_fraction and epsilon must be between 0 and 1")
    regions = tuple(GLOBAL_REGIONS)
    adjacency = {region: [] for region in regions}
    for left, right in ROUTES:
        adjacency[left].append(right)
        adjacency[right].append(left)
    if any(not neighbours for neighbours in adjacency.values()):
        raise ValueError("every region must have at least one route")

    rows: list[dict[str, Any]] = []
    strategies = ("global_isolated", "global_migration_reset", "global_migration_memory", "global_communication")
    for strategy in strategies:
        rng = random.Random(seed)
        populations = {
            region: [Agent.born(None) for _ in range(population_per_region)]
            for region in regions
        }
        for generation in range(generations):
            for region in regions:
                rewards = _rewards(region, generation, shift_generation)
                current = []
                optimal = max(range(3), key=lambda i: rewards[i])
                for agent in populations[region]:
                    old_reward, old_episodes = agent.total_reward, agent.episodes
                    agent.learn(rewards, episodes_per_agent, epsilon, rng)
                    current.append((agent.total_reward - old_reward) /
                                   (agent.episodes - old_episodes))
                rows.append({
                    "generation": generation, "strategy": strategy,
                    "region": region, "environment": GLOBAL_REGIONS[region],
                    "mean_reward": sum(current) / len(current),
                    "optimal_action_rate": sum(a.preferred_action == optimal
                                               for a in populations[region]) / len(populations[region]),
                    "population": len(populations[region]),
                    "episodes": len(populations[region]) * episodes_per_agent,
                    "environment_shifted": generation >= shift_generation,
                })
            if strategy == "global_communication":
                # Simultaneous neighbour snapshots avoid region-order effects.
                # Each region blends 25% neighbour estimates with 75% local values.
                snapshots = {
                    region: tuple(
                        sum(agent.values[action] for agent in populations[region]) /
                        len(populations[region]) for action in range(3)
                    )
                    for region in regions
                }
                for region in regions:
                    neighbours = adjacency[region]
                    message = tuple(
                        sum(snapshots[neighbour][action] for neighbour in neighbours) /
                        len(neighbours) for action in range(3)
                    )
                    for agent in populations[region]:
                        agent.values = [
                            0.75 * agent.values[action] + 0.25 * message[action]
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
                # Keep populations comparable by trimming only if stochastic routing
                # caused imbalance; use a deterministic random sample per region.
                for region in regions:
                    if len(populations[region]) > population_per_region:
                        populations[region] = rng.sample(populations[region], population_per_region)
                    while len(populations[region]) < population_per_region:
                        populations[region].append(Agent.born(None))
    return rows
