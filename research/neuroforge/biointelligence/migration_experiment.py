"""BIOINTELLIGENCE-002: migration and cross-habitat knowledge exchange.

Agents forage in distinct abstract habitats. A fraction migrate to the next
habitat each generation. We compare no migration, migration with memory reset,
and migration while retaining learned estimates. This is an abstract mechanism
test, not a biological migration model.
"""
from __future__ import annotations

import random
from typing import Any

from generational_ecosystem import Agent, HABITATS, shifted_rewards


def run_migration_experiment(
    generations: int = 60,
    population_per_habitat: int = 36,
    episodes_per_agent: int = 40,
    seed: int = 7,
    shift_generation: int = 30,
    migration_fraction: float = 0.2,
    epsilon: float = 0.15,
) -> list[dict[str, Any]]:
    if generations < 1 or population_per_habitat < 2 or episodes_per_agent < 1:
        raise ValueError("generations>=1, population_per_habitat>=2 and episodes_per_agent>=1 required")
    if not 0.0 <= migration_fraction <= 1.0 or not 0.0 <= epsilon <= 1.0:
        raise ValueError("migration_fraction and epsilon must be between 0 and 1")

    habitats = list(HABITATS)
    strategies = ("isolated", "migration_reset", "migration_exchange")
    rows: list[dict[str, Any]] = []

    for strategy_index, strategy in enumerate(strategies):
        rng = random.Random(seed + strategy_index * 100003)
        populations = {
            habitat: [Agent.born(None) for _ in range(population_per_habitat)]
            for habitat in habitats
        }
        for generation in range(generations):
            for habitat in habitats:
                rewards = shifted_rewards(HABITATS[habitat], generation, shift_generation)
                current_rewards = []
                for agent in populations[habitat]:
                    reward_before, episodes_before = agent.total_reward, agent.episodes
                    agent.learn(rewards, episodes_per_agent, epsilon, rng)
                    current_rewards.append(
                        (agent.total_reward - reward_before) /
                        (agent.episodes - episodes_before)
                    )
                optimal = max(range(3), key=lambda i: rewards[i])
                rows.append({
                    "generation": generation,
                    "strategy": strategy,
                    "habitat": habitat,
                    "mean_reward": sum(current_rewards) / population_per_habitat,
                    "optimal_action_rate": sum(a.preferred_action == optimal for a in populations[habitat]) / population_per_habitat,
                    "action_diversity": len({a.preferred_action for a in populations[habitat]}),
                    "episodes": population_per_habitat * episodes_per_agent,
                    "environment_shifted": generation >= shift_generation,
                })

            if strategy != "isolated" and migration_fraction > 0:
                migrants = max(1, round(population_per_habitat * migration_fraction))
                outgoing = {
                    habitat: populations[habitat][-migrants:]
                    for habitat in habitats
                }
                for habitat in habitats:
                    populations[habitat] = populations[habitat][:-migrants]
                for index, habitat in enumerate(habitats):
                    destination = habitats[(index + 1) % len(habitats)]
                    incoming = outgoing[habitat]
                    if strategy == "migration_reset":
                        for agent in incoming:
                            agent.values = [0.0, 0.0, 0.0]
                            agent.counts = [0, 0, 0]
                            agent.total_reward = 0.0
                            agent.episodes = 0
                    populations[destination].extend(incoming)

    return rows
