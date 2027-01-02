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

## Run
Requires Python 3.10+ and no third-party packages:

```bash
python research/neuroforge/biointelligence/generational_ecosystem.py
python research/neuroforge/biointelligence/generational_ecosystem.py --generations 100 --population 60 --episodes 50 --seed 19 --output run19.csv
python -m unittest discover -s research/neuroforge/biointelligence -p 'test_*.py' -v
```

The default run writes `biointelligence_results.csv` in the current directory and prints a compact summary. Keep raw CSVs, seeds, and configuration with any reported result.

## Limitations and next experiments
This first model has discrete strategies, stationary reward probabilities within each phase, one-way teaching from an early cohort to a later cohort, and a single champion lineage. It does not model language, migration, spatial navigation, biological inheritance, real animal behaviour, or agent consciousness.

Next steps, only after reproducing this baseline:
- run at least 30 seeds and report uncertainty intervals;
- vary teacher selection (champion, random peer, consensus);
- compare inheritance of raw estimates with compressed rules or episodic memory;
- test gradual, abrupt, and recurring environmental changes;
- add migration between habitats and inter-population knowledge exchange;
- introduce memory decay and selective forgetting;
- validate assumptions against domain-specific biological literature.

No claims of novelty or biological equivalence are made.
