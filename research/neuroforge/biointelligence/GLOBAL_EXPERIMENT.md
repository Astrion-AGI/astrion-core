# BIOINTELLIGENCE — global ecosystem experiment

## BIOINTELLIGENCE-002

This extension scales the earlier three-habitat experiment into a **12-node,
multi-continent abstract network**. Regions are named for geographic orientation
but are not real ecological datasets. Three abstract environment profiles
(coastal, forest, grassland) determine reward landscapes for three foraging
strategies.

### Conditions
- `global_isolated`: populations remain in their starting region.
- `global_migration_reset`: agents migrate along an illustrative route graph
  and reset learned estimates on arrival.
- `global_migration_memory`: agents migrate and carry learned estimates.

Every region sends a fixed fraction of its population each generation to a
random adjacent node. Population size is held constant after migration so
conditions remain comparable. Environmental reward profiles shift on a recurring
schedule after the configured shift generation.

### Run
From this directory, with the parent BIOINTELLIGENCE folder on the Python path:
`python -m unittest discover -s research/neuroforge/biointelligence -p 'test_*.py'`

The experiment is standard-library-only and returns per-generation, per-region
metrics. Preserve raw results by seed; compare paired seeds and report uncertainty.

### Interpretation and limits
This is a controlled toy model of migration and memory transfer, not a globe
simulation of actual animal species, human history, or cultures. The route graph
is illustrative, not a map of real migration corridors. It has no language,
geodesic distances, climate data, energy budgets, disease, family structures,
realistic demographic processes, or empirical biological validation. Reward is
task performance, not intelligence. A future version should add geographic
coordinates and route costs from properly licensed datasets, explicit message
exchange, diverse teacher-selection strategies, and pre-registered hypotheses.
