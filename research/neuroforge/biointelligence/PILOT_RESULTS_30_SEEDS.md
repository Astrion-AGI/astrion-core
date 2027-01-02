# BIOINTELLIGENCE pilot benchmark — 30 seeds

**Status:** completed locally on 2027-01-02. This is an exploratory simulation result, not a biological finding.

## Configuration

- Seeds: 0–29 (30 independent deterministic seeds)
- Generations: 30 per run
- Population: 24 agents per habitat
- Learning budget: 20 episodes per agent per generation
- Habitats: coastal, forest, grassland
- Environmental shift: generation 15
- Migration rate: 20% per generation, cyclic movement between habitats
- Runtime: approximately 9 seconds for both experiment families on the execution environment
- Tests: 10/10 unit tests passed

The baseline experiment compares individual learning, social teaching, generational inheritance, and social teaching plus inheritance. The migration experiment compares isolated populations, migration with memory reset, and migration carrying learned estimates.

Reported means first average generation/habitat cells within each seed and then average those 30 seed means. SD is the standard deviation across seed means. Reward is a task-specific fraction in [0,1], not an intelligence score.

## Mean reward

| Experiment | Condition | Pre-shift mean (SD) | Post-shift mean (SD) |
|---|---|---:|---:|
| Baseline | Individual | 0.589730 (0.006090) | 0.589603 (0.006055) |
| Baseline | Social | 0.644725 (0.004323) | 0.645039 (0.004827) |
| Baseline | Inheritance | 0.718934 (0.004663) | 0.713403 (0.007036) |
| Baseline | Social + inheritance | 0.723679 (0.004609) | 0.721519 (0.005252) |
| Migration | Isolated | 0.717353 (0.005303) | 0.403924 (0.009815) |
| Migration | Migration + reset | 0.690940 (0.004860) | 0.441713 (0.010353) |
| Migration | Migration + knowledge | 0.671258 (0.004571) | 0.421545 (0.008429) |

## Exploratory paired differences

Differences below are condition A minus condition B, calculated within each seed. Parenthetical intervals are approximate 95% normal intervals across 30 paired seed differences; they are not adjusted for multiple comparisons.

| Phase | Comparison | Mean difference | Approx. 95% interval |
|---|---|---:|---:|
| Pre | Social − individual | +0.0550 | [+0.0524, +0.0576] |
| Pre | Inheritance − individual | +0.1292 | [+0.1266, +0.1318] |
| Pre | Social + inheritance − inheritance | +0.0047 | [+0.0027, +0.0068] |
| Post | Social − individual | +0.0554 | [+0.0529, +0.0580] |
| Post | Inheritance − individual | +0.1238 | [+0.1202, +0.1274] |
| Post | Social + inheritance − inheritance | +0.0081 | [+0.0045, +0.0117] |
| Pre | Migration + knowledge − isolated | −0.0461 | [−0.0471, −0.0451] |
| Pre | Migration + reset − isolated | −0.0264 | [−0.0277, −0.0252] |
| Post | Migration + knowledge − isolated | +0.0176 | [+0.0157, +0.0196] |
| Post | Migration + reset − isolated | +0.0378 | [+0.0352, +0.0404] |

## Interpretation — hypotheses, not conclusions about nature

1. In this toy task, passing learned estimates between generations improved reward over independent learning.
2. Social teaching also improved reward, and combining it with inheritance gave a smaller additional gain over inheritance alone.
3. Migration was costly before the environmental shift, when populations were specialized to their habitats.
4. After the shift, both migration conditions outperformed isolation; resetting memory on arrival performed best in this particular setup. This suggests a testable trade-off between useful prior knowledge and negative transfer across different environments.

## Important limitations

- Each agent chooses among only three abstract strategies; this is a small multi-armed-bandit task.
- The three habitats are fixed reward vectors, not spatially realistic ecosystems.
- Social teaching uses one early-cohort champion; inheritance uses a champion lineage.
- Migration is cyclic and carries no route choice, navigation, communication, or demographic costs.
- The reward landscapes shift in a single scripted way.
- The 30 seeds are independent runs of the same simplified model, not independent biological replications.
- These outcomes do not establish animal cognition, cultural evolution, human history, general intelligence, or a new intelligence mechanism.

## Next experiment

Test whether the observed migration trade-off survives richer conditions: gradual and recurring environmental changes, multiple teacher-selection rules, selective memory decay, route costs, and explicit inter-population communication. Preserve per-seed raw data and pre-register the primary outcome before expanding the model.
