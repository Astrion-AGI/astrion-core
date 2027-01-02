"""BIOINTELLIGENCE-001: a small generational social-learning ecosystem.

Standard-library only. This is an abstract multi-armed foraging model, not a
biological model and not evidence that simulated agents are generally intelligent.
"""
from __future__ import annotations

import argparse
import csv
import json
import random
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

ARMS = 3
HABITATS = {
    "coastal": (0.78, 0.42, 0.25),
    "forest": (0.30, 0.76, 0.40),
    "grassland": (0.38, 0.32, 0.80),
}


@dataclass
class Agent:
    values: list[float]
    counts: list[int]
    total_reward: float = 0.0
    episodes: int = 0

    @classmethod
    def born(cls, inherited: tuple[list[float], list[int]] | None) -> "Agent":
        if inherited is None:
            return cls([0.0] * ARMS, [0] * ARMS)
        values, counts = inherited
        # Inherited experience is useful but not treated as infallible.
        return cls(values.copy(), [min(c, 8) for c in counts])

    def learn(self, rewards: tuple[float, ...], episodes: int,
              epsilon: float, rng: random.Random) -> None:
        for _ in range(episodes):
            if rng.random() < epsilon:
                action = rng.randrange(ARMS)
            else:
                best = max(self.values)
                ties = [i for i, value in enumerate(self.values)
                        if value == best]
                action = rng.choice(ties)
            reward = 1.0 if rng.random() < rewards[action] else 0.0
            self.counts[action] += 1
            n = self.counts[action]
            self.values[action] += (reward - self.values[action]) / n
            self.total_reward += reward
            self.episodes += 1

    @property
    def mean_reward(self) -> float:
        return self.total_reward / self.episodes if self.episodes else 0.0

    @property
    def preferred_action(self) -> int:
        best = max(self.values)
        return self.values.index(best)


def shifted_rewards(base: tuple[float, ...], generation: int,
                    shift_generation: int) -> tuple[float, ...]:
    if generation < shift_generation:
        return base
    # Rotate the reward landscape once: old knowledge can become misleading.
    shift = 1 + ((generation - shift_generation) // max(1, shift_generation))
    shift %= ARMS
    return tuple(base[(i - shift) % ARMS] for i in range(ARMS))


def run_experiment(
    generations: int = 60,
    population_size: int = 36,
    episodes_per_agent: int = 40,
    seed: int = 7,
    shift_generation: int = 30,
    epsilon: float = 0.15,
    habitats: dict[str, tuple[float, ...]] | None = None,
) -> list[dict[str, object]]:
    """Run four matched-budget populations and return one row per generation.

    Arms represent alternative foraging strategies. Each habitat has a different
    reward landscape. At shift_generation the landscape rotates, testing adaptation.
    The first half of a social cohort learns independently; its strongest agent
    becomes a cultural teacher for the second half.
    """
    if generations < 1 or population_size < 4 or episodes_per_agent < 1:
        raise ValueError("generations>=1, population_size>=4 and episodes_per_agent>=1 required")
    if not 0.0 <= epsilon <= 1.0:
        raise ValueError("epsilon must be between 0 and 1")
    habitats = habitats or HABITATS
    strategies = ("individual", "social", "inheritance", "social_inheritance")
    rngs = {
        (strategy, habitat): random.Random(seed + i * 1009 + j * 9176)
        for i, strategy in enumerate(strategies)
        for j, habitat in enumerate(habitats)
    }
    champions: dict[tuple[str, str], tuple[list[float], list[int]] | None] = {
        (strategy, habitat): None for strategy in strategies for habitat in habitats
    }
    rows: list[dict[str, object]] = []

    for generation in range(generations):
        for strategy in strategies:
            for habitat, base in habitats.items():
                rng = rngs[(strategy, habitat)]
                rewards = shifted_rewards(base, generation, shift_generation)
                uses_social = strategy in ("social", "social_inheritance")
                uses_inheritance = strategy in ("inheritance", "social_inheritance")
                inherited = champions[(strategy, habitat)] if uses_inheritance else None
                agents = [Agent.born(inherited) for _ in range(population_size)]
                teacher = None
                split = population_size // 2

                for index, agent in enumerate(agents):
                    if uses_social and index >= split and teacher is not None and rng.random() < 0.8:
                        agent.values = teacher.values.copy()
                        agent.counts = [min(c, 8) for c in teacher.counts]
                    agent.learn(rewards, episodes_per_agent, epsilon, rng)
                    if uses_social and index == split - 1:
                        teacher = max(agents[:split], key=lambda item: item.mean_reward)

                champion = max(agents, key=lambda item: item.mean_reward)
                if uses_inheritance:
                    champions[(strategy, habitat)] = (champion.values.copy(),
                                                       champion.counts.copy())
                optimal = max(range(ARMS), key=lambda i: rewards[i])
                rows.append({
                    "generation": generation,
                    "strategy": strategy,
                    "habitat": habitat,
                    "mean_reward": sum(a.mean_reward for a in agents) / population_size,
                    "optimal_action_rate": sum(a.preferred_action == optimal for a in agents) / population_size,
                    "action_diversity": len({a.preferred_action for a in agents}),
                    "optimal_action": optimal,
                    "episodes": population_size * episodes_per_agent,
                    "environment_shifted": generation >= shift_generation,
                })
    return rows


def write_csv(rows: Iterable[dict[str, object]], path: str) -> None:
    rows = list(rows)
    if not rows:
        raise ValueError("no experiment rows to write")
    with Path(path).open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--generations", type=int, default=60)
    parser.add_argument("--population", type=int, default=36)
    parser.add_argument("--episodes", type=int, default=40)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--shift-generation", type=int, default=30)
    parser.add_argument("--output", default="biointelligence_results.csv")
    args = parser.parse_args()
    rows = run_experiment(args.generations, args.population, args.episodes,
                          args.seed, args.shift_generation)
    write_csv(rows, args.output)
    summary = {}
    for strategy in sorted({str(r["strategy"]) for r in rows}):
        selected = [r for r in rows if r["strategy"] == strategy]
        summary[strategy] = round(
            sum(float(r["mean_reward"]) for r in selected) / len(selected), 4)
    print(json.dumps({"rows": len(rows), "output": args.output,
                      "mean_reward_by_strategy": summary}, indent=2))


if __name__ == "__main__":
    main()
