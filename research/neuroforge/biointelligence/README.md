# BIOINTELLIGENCE-001 — Generational Artificial Ecosystem

## Purpose
A reproducible, CPU-only first experiment for NEUROFORGE. It tests whether within-generation social learning and between-generation knowledge inheritance improve performance in changing environments. This abstract model is not a simulation of real animals, human societies, or general intelligence.

## Model
- Three distinct habitats have different reward landscapes.
- Each agent learns among three abstract foraging strategies (a multi-armed bandit).
- Agents have a fixed episode budget; a generation ends after every agent acts.
- Social-learning populations use the strongest agent in the first half of a cohort as a cultural teacher for the second half.
- Inheritance populations pass the previous generation's champion estimates to the next generation, with inherited evidence capped so it can be revised.
- At a configured generation, each habitat's reward landscape rotates to test adaptation when previously useful knowledge becomes misleading.

## Matched experimental arms
1. `individual`: independent learning; no social teaching or inheritance.
2. `social`: within-generation teaching only.
3. `inheritance`: champion knowledge passed between generations only.
4. `social_inheritance`: both mechanisms.

All arms use the same population size, episode budget, exploration rate, habitats, and deterministic seed schedule. Separate random streams are used per arm/habitat.

## Outcomes
- Mean reward: average reward per agent.
- Optimal-action rate: fraction of agents whose highest estimated-value action matches the currently best action.
- Action diversity: number of distinct preferred actions in the population.
- Environment-shift flag: identifies generations after the change.

These are task-specific measures, not general intelligence scores. Repeat with many seeds before drawing conclusions. Report both pre-shift and post-shift performance; inheritance can retain knowledge but can also slow adaptation.

## BIOINTELLIGENCE-002: migration and knowledge exchange
`migration_experiment.py` adds three conditions across the same three abstract habitats:
1. `isolated`: populations remain in their original habitat.
2. `migration_reset`: 20% migrate to the next habitat each generation, but learned estimates are reset.
3. `migration_exchange`: the same migration occurs while agents retain their learned estimates.

This separates the effect of movement from the effect of carrying knowledge between environments. It is still an abstract mechanism test, not a biological migration model. Migrants move cyclically between habitats; no geography, routes, communication language, or real animal data are represented.

## Reproducible benchmark
The GitHub Actions workflow runs all unit tests and a 30-seed benchmark for both experiments. It stores raw per-generation/per-habitat CSVs and a summary containing per-seed means, across-seed means, standard deviations, and seed counts. Results must be interpreted as task-specific evidence, not a general intelligence score. The workflow artifact is the source of benchmark data; no result should be claimed until the run has completed successfully.

## Run locally
Requires Python 3.10+ and no third-party packages:

```bash
python research/neuroforge/biointelligence/generational_ecosystem.py
python -m unittest discover -s research/neuroforge/biointelligence -p 'test_*.py' -v
```

## Limitations and next experiments
These models use discrete strategies, stationary reward probabilities within each phase, simplified social teaching, champion-based inheritance, and a small number of habitats. They do not model language, spatial navigation, real animal behaviour, biological inheritance, human history, or agent consciousness.

Next steps:
- run and inspect the 30-seed benchmark before drawing conclusions;
- test alternative teacher selection (champion, random peer, consensus);
- compare inheritance of raw estimates with compressed rules or episodic memory;
- test gradual, abrupt, and recurring environmental changes;
- add route-aware migration and explicit inter-population communication;
- introduce memory decay and selective forgetting;
- validate assumptions against domain-specific biological literature.

No claims of novelty or biological equivalence are made.


## BIOINTELLIGENCE-003: inter-region communication
`global_ecosystem.py` now includes a fourth matched condition, `global_communication`. Each region broadcasts a simultaneous snapshot of its mean action-value estimates to adjacent regions; agents blend 25% neighbour information with 75% of their local estimates. This condition does not migrate agents, helping distinguish information exchange from physical movement. The comparison is exploratory: communication can spread useful discoveries or transmit misleading estimates across different environments. Evaluate it against all three existing global conditions across paired seeds and report pre-/post-shift results separately.
