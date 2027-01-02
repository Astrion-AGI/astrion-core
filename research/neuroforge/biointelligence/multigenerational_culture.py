"""BIOINTELLIGENCE-006: multigenerational cultural transmission pilot.

A small deterministic, standard-library-only model of persistent individuals,
age classes, parent/peer links, and two task-knowledge domains. This is an
abstract mechanism test, not a biological simulation.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import random
from typing import Any

DOMAINS = ("movement", "foraging")
TRANSMISSION_CONDITIONS = (
    "individual_only",
    "vertical",
    "horizontal",
    "oblique",
    "mixed",
)
NETWORK_STRUCTURES = ("modular", "fission_fusion", "high_mixing")
EXPOSURE_BUDGET = 3


@dataclass
class Knowledge:
    action: int
    confidence: float
    origin_id: str
    source_id: str
    learned_generation: int
    channel: str


@dataclass
class Agent:
    agent_id: str
    group: int
    age_class: str
    age: int
    parent_id: str | None
    knowledge: dict[str, Knowledge] = field(default_factory=dict)


def _optimal_action(group: int, domain: str, generation: int, shift_generation: int) -> int:
    base = group % 3 if domain == "foraging" else (group + 1) % 3
    return (base + (1 if generation >= shift_generation else 0)) % 3


def _new_agent(agent_id: str, group: int, age_class: str, age: int,
               parent_id: str | None, rng: random.Random) -> Agent:
    agent = Agent(agent_id, group, age_class, age, parent_id)
    for domain in DOMAINS:
        agent.knowledge[domain] = Knowledge(
            action=rng.randrange(3), confidence=0.35,
            origin_id=agent_id, source_id=agent_id,
            learned_generation=-1, channel="initial",
        )
    return agent


def _initial_population(group_count: int, cohort_size: int,
                        rng: random.Random) -> dict[str, Agent]:
    population: dict[str, Agent] = {}
    for group in range(group_count):
        elders = []
        adults = []
        for i in range(cohort_size):
            elder_id = f"g{group}-elder-{i}"
            adult_id = f"g{group}-adult-{i}"
            population[elder_id] = _new_agent(elder_id, group, "elder", 2, None, rng)
            population[adult_id] = _new_agent(adult_id, group, "adult", 1, None, rng)
            elders.append(elder_id)
            adults.append(adult_id)
        for i in range(cohort_size):
            parent_id = adults[i % len(adults)]
            juvenile_id = f"g{group}-juvenile-{i}"
            population[juvenile_id] = _new_agent(
                juvenile_id, group, "juvenile", 0, parent_id, rng
            )
    return population


def _connected_groups(group: int, generation: int, group_count: int,
                      structure: str) -> set[int]:
    if structure == "modular":
        return {group}
    if structure == "high_mixing":
        return set(range(group_count))
    # Temporary fission-fusion association: each group gains a rotating partner.
    partner = (group + 1 + generation % (group_count - 1)) % group_count
    return {group, partner}


def _teacher_slots(agent: Agent, population: dict[str, Agent], generation: int,
                   group_count: int, structure: str, condition: str,
                   rng: random.Random) -> list[tuple[Agent, str]]:
    if condition == "individual_only":
        return []

    connected = _connected_groups(agent.group, generation, group_count, structure)
    slots: list[tuple[Agent, str]] = []

    def choose(candidates: list[Agent], channel: str, count: int) -> None:
        if not candidates:
            return
        for teacher in rng.choices(candidates, k=count):
            slots.append((teacher, channel))

    parent = population.get(agent.parent_id or "")
    peers = [
        other for other in population.values()
        if other.agent_id != agent.agent_id
        and other.age_class == "juvenile"
        and other.group in connected
    ]
    elders = [
        other for other in population.values()
        if other.age_class == "elder" and other.group in connected
    ]

    if condition == "vertical":
        choose([parent] if parent else [], "vertical", EXPOSURE_BUDGET)
    elif condition == "horizontal":
        choose(peers, "horizontal", EXPOSURE_BUDGET)
    elif condition == "oblique":
        choose(elders, "oblique", EXPOSURE_BUDGET)
    elif condition == "mixed":
        choose([parent] if parent else [], "vertical", 1)
        choose(peers, "horizontal", 1)
        choose(elders, "oblique", 1)
    return slots


def _observe(agent: Agent, domain: str, generation: int, shift_generation: int,
             local_accuracy: float, rng: random.Random, confidence: float) -> None:
    correct = _optimal_action(agent.group, domain, generation, shift_generation)
    if rng.random() < local_accuracy:
        action = correct
    else:
        action = rng.choice([value for value in range(3) if value != correct])
    current = agent.knowledge.get(domain)
    if current is None or confidence >= current.confidence:
        agent.knowledge[domain] = Knowledge(
            action, confidence, agent.agent_id, agent.agent_id,
            generation, "individual",
        )


def _social_update(agent: Agent, domain: str, slots: list[tuple[Agent, str]],
                   generation: int) -> None:
    # Repeated copies of one origin are one source, not independent evidence.
    distinct: dict[str, tuple[Knowledge, str, str]] = {}
    for teacher, channel in slots:
        record = teacher.knowledge.get(domain)
        if record is None:
            continue
        prior = distinct.get(record.origin_id)
        if prior is None or record.confidence > prior[0].confidence:
            distinct[record.origin_id] = (record, teacher.agent_id, channel)
    if not distinct:
        return

    current = agent.knowledge.get(domain)
    candidates = sorted(
        distinct.values(),
        key=lambda item: (item[0].confidence, item[0].learned_generation, item[1]),
        reverse=True,
    )
    record, teacher_id, channel = candidates[0]
    transmitted_confidence = record.confidence * 0.90
    if current is None or transmitted_confidence > current.confidence:
        agent.knowledge[domain] = Knowledge(
            action=record.action,
            confidence=transmitted_confidence,
            origin_id=record.origin_id,
            source_id=teacher_id,
            learned_generation=generation,
            channel=channel,
        )


def _advance_generation(population: dict[str, Agent], group_count: int,
                        cohort_size: int, rng: random.Random) -> dict[str, Agent]:
    next_population: dict[str, Agent] = {}
    for group in range(group_count):
        current = [a for a in population.values() if a.group == group]
        adults = sorted((a for a in current if a.age_class == "adult"), key=lambda a: a.agent_id)
        juveniles = sorted((a for a in current if a.age_class == "juvenile"), key=lambda a: a.agent_id)

        for agent in adults:
            agent.age_class = "elder"
            agent.age += 1
            next_population[agent.agent_id] = agent
        for agent in juveniles:
            agent.age_class = "adult"
            agent.age += 1
            next_population[agent.agent_id] = agent

        for i in range(cohort_size):
            parent = juveniles[i % len(juveniles)]
            child_id = f"g{group}-gen{parent.age}-juvenile-{i}"
            next_population[child_id] = Agent(
                child_id, group, "juvenile", 0, parent.agent_id, {}
            )
    return next_population


def run_multigenerational_experiment(
    generations: int = 20,
    shift_generation: int = 10,
    seed: int = 0,
    group_count: int = 4,
    cohort_size: int = 2,
    transmission: str = "mixed",
    network: str = "modular",
    innovation_rate: float = 0.08,
    local_accuracy: float = 0.85,
) -> list[dict[str, Any]]:
    """Run one matched transmission/network condition and return agent-level rows."""
    if generations < 2 or not 1 <= shift_generation < generations:
        raise ValueError("require generations>=2 and 1<=shift_generation<generations")
    if group_count < 2 or cohort_size < 1:
        raise ValueError("require group_count>=2 and cohort_size>=1")
    if transmission not in TRANSMISSION_CONDITIONS:
        raise ValueError("unknown transmission condition")
    if network not in NETWORK_STRUCTURES:
        raise ValueError("unknown network structure")
    if not 0 <= innovation_rate <= 1 or not 0 <= local_accuracy <= 1:
        raise ValueError("innovation_rate and local_accuracy must be between 0 and 1")

    rng = random.Random(seed)
    population = _initial_population(group_count, cohort_size, rng)
    rows: list[dict[str, Any]] = []

    for generation in range(generations):
        # Phase 1: individual observations and innovations.
        for agent in sorted(population.values(), key=lambda item: item.agent_id):
            for domain in DOMAINS:
                if rng.random() < innovation_rate:
                    _observe(agent, domain, generation, shift_generation,
                             local_accuracy, rng, confidence=0.68)

        # Phase 2: freeze the post-innovation state. Social messages can use
        # current-generation discoveries, but cannot relay another agent's
        # social update from earlier in this same generation.
        teacher_snapshot = {
            agent_id: Agent(
                agent.agent_id, agent.group, agent.age_class, agent.age,
                agent.parent_id,
                {domain: Knowledge(record.action, record.confidence, record.origin_id,
                                   record.source_id, record.learned_generation, record.channel)
                 for domain, record in agent.knowledge.items()},
            )
            for agent_id, agent in population.items()
        }
        slots_by_agent = {
            agent.agent_id: _teacher_slots(
                agent, teacher_snapshot, generation, group_count, network, transmission, rng
            )
            for agent in population.values() if agent.age_class == "juvenile"
        }

        for agent_id, slots in slots_by_agent.items():
            agent = population[agent_id]
            for domain in DOMAINS:
                if transmission == "individual_only":
                    # Three private observations replace the three social exposure slots.
                    for _ in range(EXPOSURE_BUDGET):
                        _observe(agent, domain, generation, shift_generation,
                                 local_accuracy, rng, confidence=0.62)
                else:
                    _social_update(agent, domain, slots, generation)

        for agent in sorted(population.values(), key=lambda item: item.agent_id):
            for domain in DOMAINS:
                record = agent.knowledge.get(domain)
                if record is None:
                    continue
                optimal = _optimal_action(agent.group, domain, generation, shift_generation)
                rows.append({
                    "seed": seed,
                    "generation": generation,
                    "agent_id": agent.agent_id,
                    "group": agent.group,
                    "age_class": agent.age_class,
                    "age": agent.age,
                    "parent_id": agent.parent_id or "",
                    "domain": domain,
                    "action": record.action,
                    "optimal_action": optimal,
                    "reward": int(record.action == optimal),
                    "confidence": record.confidence,
                    "origin_id": record.origin_id,
                    "source_id": record.source_id,
                    "knowledge_age": generation - record.learned_generation,
                    "transmission_channel": record.channel,
                    "environment_phase": "pre_shift" if generation < shift_generation else "post_shift",
                })

        population = _advance_generation(population, group_count, cohort_size, rng)

    return rows
