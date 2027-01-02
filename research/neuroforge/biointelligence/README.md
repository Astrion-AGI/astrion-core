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

## BIOINTELLIGENCE-003: global communication and trust
`global_ecosystem.py` compares nine conditions across 12 abstract regions:
1. `global_isolated`: no migration or information exchange.
2. `global_migration_reset`: agents migrate to adjacent regions with learned values reset.
3. `global_migration_memory`: agents migrate while retaining learned values.
4. `global_communication`: exchange with adjacent regions.
5. `global_broadcast`: exchange with all other regions.
6. `global_random_peer`: exchange with three randomly selected peers.
7. `global_bandwidth_limited`: exchange with one randomly selected adjacent region per round.
8. `global_noisy_communication`: adjacent-region messages receive Gaussian noise (standard deviation 0.15).
9. `global_selective_trust`: adjacent-region messages are weighted less when they disagree with local estimates.

Communication uses simultaneous snapshots to prevent region-order effects. The standard blend is 75% local estimate and 25% received estimate; selective trust scales the received share by inverse disagreement. This is a deliberately simple trust heuristic, not a validated model of social trust. Noisy and selective-trust conditions test robustness when information is unreliable.

The region names and route graph are illustrative labels only. They are not calibrated maps, animal migration corridors, or claims about real ecological connectivity. The communication channel transmits abstract action-value vectors, not natural language.

## Statistical reporting
The global benchmark uses 30 deterministic seeds and preserves raw per-seed, per-generation, per-region observations. It also produces:
- aggregate pre-/post-shift summaries across seeds;
- per-region summaries, so an aggregate improvement cannot hide regions that lose;
- paired seed-level differences against the isolated condition, with paired 95% t-intervals (30 seeds; 29 degrees of freedom).

The paired intervals are exploratory and unadjusted for the many strategy × region × phase comparisons. They must not be treated as confirmatory significance tests. Seeds are reproducibility units for this simulator, not independent biological populations. Report effect sizes and variability, inspect every region, and replicate promising results with new environments, topologies, noise levels and independent task designs before making broader claims.

## Reproducible benchmark
The GitHub Actions workflow runs unit tests and deterministic multi-seed benchmarks. It stores raw per-generation/per-region CSVs and summary artifacts. Results must be interpreted as task-specific evidence, not a general intelligence score. The workflow artifact is the source of benchmark data; no result should be claimed until the run has completed successfully.

## Run locally
Requires Python 3.10+ and no third-party packages:

```bash
python research/neuroforge/biointelligence/generational_ecosystem.py
python -m unittest discover -s research/neuroforge/biointelligence -p 'test_*.py' -v
```

## Limitations and next experiments
These models use discrete strategies, stationary reward probabilities within each phase, simplified social teaching, champion-based inheritance, abstract regions and a small number of actions. They do not model language, spatial navigation, real animal behaviour, biological inheritance, human history, or agent consciousness.

Next steps:
- replicate promising communication results with more seeds and held-out environment maps;
- vary communication bandwidth, latency, message corruption and selective trust;
- introduce source provenance and test resistance to adversarial misinformation;
- compare local, global and hierarchical networks;
- compare alternative teacher selection (champion, random peer, consensus);
- compare inherited raw estimates with compressed rules or episodic memory;
- test gradual, abrupt, and recurring environmental changes;
- introduce selective forgetting and memory decay;
- validate assumptions against domain-specific biological literature.

No claims of novelty or biological equivalence are made.
