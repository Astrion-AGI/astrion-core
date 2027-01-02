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
`global_ecosystem.py` compares twelve conditions across 12 abstract regions:
1. `global_isolated`: no migration or information exchange.
2. `global_migration_reset`: agents migrate to adjacent regions with learned values reset.
3. `global_migration_memory`: agents migrate while retaining learned values.
4. `global_communication`: exchange with adjacent regions.
5. `global_broadcast`: exchange with all other regions.
6. `global_random_peer`: exchange with three randomly selected peers.
7. `global_bandwidth_limited`: exchange with one randomly selected adjacent region per round.
8. `global_adaptive_similarity`: each region exchanges with its three most similar peers, based on current action-value estimates.
9. `global_adaptive_diversity`: each region exchanges with its three most different peers, based on current action-value estimates.
10. `global_noisy_communication`: adjacent-region messages receive Gaussian noise (standard deviation 0.15).
11. `global_selective_trust`: adjacent-region messages are weighted less when they disagree with local estimates.
12. `global_entropy_guard`: adjacent-region communication is attenuated when the receiving region's preferred-action entropy falls below 0.35 (scaled linearly to zero). This is a heuristic intervention intended to test whether reducing information flow during local consensus protects adaptation; it is not a validated biological mechanism.

Communication uses simultaneous snapshots to prevent region-order effects. The standard blend is 75% local estimate and 25% received estimate; selective trust scales the received share by inverse disagreement. This is a deliberately simple trust heuristic, not a validated model of social trust. Noisy and selective-trust conditions test robustness when information is unreliable.

The region names and route graph are illustrative labels only. They are not calibrated maps, animal migration corridors, or claims about real ecological connectivity. The communication channel transmits abstract action-value vectors, not natural language.

The global experiment also records population-level preferred-action diversity: the number of distinct preferred actions and normalized Shannon entropy over the three actions (0 = complete consensus; 1 = evenly distributed preferences). These are descriptive diversity measures, not direct measures of intelligence or useful knowledge. The workflow summarizes entropy by strategy and phase so consensus/dispersion can be compared with reward and adaptation.

## Statistical reporting
The global benchmark uses 30 deterministic seeds and preserves raw per-seed, per-generation, per-region observations. It also produces:
- aggregate pre-/post-shift summaries across seeds;
- per-region summaries, so an aggregate improvement cannot hide regions that lose;
- paired seed-level differences against the isolated condition, with paired 95% t-intervals (30 seeds; 29 degrees of freedom).

The paired intervals are exploratory and unadjusted for the many strategy × region × phase comparisons. They must not be treated as confirmatory significance tests. Seeds are reproducibility units for this simulator, not independent biological populations. Report effect sizes and variability, inspect every region, and replicate promising results with new environments, topologies, noise levels and independent task designs before making broader claims.

## BIOINTELLIGENCE-004: environment-map robustness

The global model now exposes three balanced abstract environment assignments:
- `canonical`: the original fixed assignment;
- `clustered`: the three environment types are grouped in sorted region-label order;
- `shuffled`: a fixed-seed shuffle of the same balanced environment labels.

The maps are deliberately synthetic. They test whether conclusions depend on one particular assignment of reward landscapes to nodes; they do not represent real geography or ecology. The workflow repeats all twelve strategies across all three maps with 30 seeds per map and saves raw and summary CSV artifacts. This is a robustness check, not an independent biological replication.

## BIOINTELLIGENCE-003 first 30-seed results

The initial nine-condition 30-seed benchmark artifact records the following mean rewards (task-specific, not intelligence scores):

| Condition | Pre-shift | Post-shift |
|---|---:|---:|
| Isolated | 0.6886 | 0.4104 |
| Adjacent communication | 0.6774 | 0.5887 |
| Global broadcast | 0.6867 | 0.6142 |
| Random peers | 0.6858 | 0.6143 |
| One-neighbour bandwidth limit | 0.6724 | 0.5820 |
| Noisy communication | 0.6693 | 0.5688 |
| Selective trust | 0.6820 | 0.5794 |
| Migration with reset | 0.6561 | 0.5193 |
| Migration with memory | 0.6406 | 0.4899 |

Planned paired contrasts across the same 30 seeds show:
- Global broadcast minus isolation after the shift: +0.2038 (95% CI 0.1999 to 0.2077).
- Global broadcast minus adjacent communication after the shift: +0.0255 (95% CI 0.0224 to 0.0287).
- Global broadcast minus random peers after the shift: -0.0001 (95% CI -0.0041 to 0.0040), providing no evidence of a meaningful difference in this run.
- Selective trust minus noisy communication after the shift: +0.0105 (95% CI 0.0018 to 0.0193).

Interpretation is limited to this simulator and its fixed reward maps. Communication did not improve pre-shift aggregate reward over isolation, but it substantially improved post-shift adaptation. Global broadcast and random-peer exchange performed similarly after the shift; the broadcast topology outperformed adjacent-only exchange. The simple selective-trust heuristic reduced the penalty from noisy messages, but the gain was modest. These are exploratory comparisons: confidence intervals are not multiplicity-adjusted, and the simulation is not a biological model. Independent task designs, held-out environment maps and robustness tests are required before generalizing.

### BIOINTELLIGENCE-003 adaptive-network follow-up

The adaptive topology arms were added in a subsequent 30-seed run:
- `global_adaptive_similarity`: 0.7023 pre-shift, 0.3604 post-shift.
- `global_adaptive_diversity`: 0.6720 pre-shift, 0.6029 post-shift.

Paired post-shift contrasts:
- Adaptive similarity minus global broadcast: -0.2538 (95% CI -0.2582 to -0.2494).
- Adaptive diversity minus global broadcast: -0.0113 (95% CI -0.0180 to -0.0045).
- Adaptive similarity minus adaptive diversity: -0.2426 (95% CI -0.2499 to -0.2352).

Across all three environment maps, adaptive similarity underperformed isolation after the shift by approximately 0.05, while adaptive diversity exceeded isolation by approximately 0.19. In this task, routing information toward similar estimated peers performed well before the change but failed to adapt afterwards; routing toward dissimilar peers retained much stronger post-shift performance. A possible explanation is consensus lock-in or over-specialization, but the current experiment does not isolate that mechanism. Treat this as a hypothesis for the next controlled study, not a general conclusion about homophily or social networks.

### BIOINTELLIGENCE-003 entropy-guard intervention

A follow-up condition attenuates adjacent-region communication when local preferred-action entropy is low (threshold 0.35). In the 30-seed benchmark, it achieved mean reward 0.5045 after the environmental shift, compared with 0.4104 for isolation, 0.6142 for global broadcast, and 0.3604 for adaptive-similarity routing. Its post-shift entropy was 0.3124. Across the three synthetic environment maps, post-shift reward was 0.5045 (canonical), 0.4657 (clustered), and 0.4773 (shuffled).

This intervention did not preserve the broadcast-level performance and should not be treated as a successful solution to consensus lock-in. It is a useful negative result: reducing information flow as a function of local entropy alone is insufficient in this task. The next study should separate local population diversity from diversity of information sources and test mechanisms that preserve minority hypotheses without simply suppressing communication.

### BIOINTELLIGENCE-004 initial map-robustness observation

In the first completed 30-seed-per-map artifact, post-shift mean reward for global broadcast was 0.6142 on the canonical map, 0.6139 on the clustered map, and 0.6161 on the shuffled map. Random-peer exchange was similarly stable (0.6143, 0.6104, 0.6156). Adjacent-only communication was more map-sensitive (0.5887, 0.5123, 0.5291). Isolation remained near 0.41 across all three maps.

This suggests the broadcast/random-peer advantage is not confined to the original region assignment in this toy environment, while local-neighbour exchange is more sensitive to which environments are connected. This remains an exploratory result from three synthetic maps generated by the same simulator. It is not external validation or evidence about real biological networks. Paired map-specific comparisons are now included in the workflow artifact.

### BIOINTELLIGENCE-004 paired map effects

The paired 30-seed differences versus isolation after the shift were:
- Global broadcast: +0.2038 (canonical), +0.2049 (clustered), +0.2037 (shuffled).
- Random-peer exchange: +0.2039, +0.2014, +0.2033.
- Adjacent-only exchange: +0.1783, +0.1033, +0.1167.
- One-neighbour bandwidth limit: +0.1716, +0.1098, +0.1255.

The per-map 95% paired intervals for broadcast versus isolation were 0.1999–0.2077, 0.2014–0.2085, and 0.1995–0.2079, respectively. This supports robustness of the broadcast effect across these three generated maps, not across arbitrary environments or real-world systems. These intervals are exploratory and not multiplicity-adjusted.

## Reproducible benchmark
The GitHub Actions workflow runs unit tests and deterministic multi-seed benchmarks. It stores raw per-generation/per-region CSVs and summary artifacts. Results must be interpreted as task-specific evidence, not a general intelligence score. The workflow artifact is the source of benchmark data; no result should be claimed until the run has completed successfully.

## Run locally
Requires Python 3.10+ and no third-party packages:

```bash
python research/neuroforge/biointelligence/generational_ecosystem.py
python -m unittest discover -s research/neuroforge/biointelligence -p 'test_*.py' -v
```

## Biological literature grounding

The simulator's mechanisms are deliberately abstract. The following reviews help define what future models should represent and what must not be conflated:

- Ioannou & Laskowski (2023), [A multi-scale review of the dynamics of collective behaviour](https://doi.org/10.1098/rstb.2022.0059), emphasizes the need to connect rapid local interactions with development, learning and evolutionary timescales. This supports measuring both short-term coordination and long-lived population change rather than treating a one-generation snapshot as collective intelligence.
- McCormick et al. (2024), [Information cascades spread adaptive and maladaptive behaviours in group-living animals](https://doi.org/10.1016/j.anbehav.2023.12.007), distinguishes beneficial, neutral and harmful cascades. This motivates explicit misinformation/cascade tests and measuring both adaptation and propagation cost.
- Harrison et al. (2024), [The forgotten adaptive social benefits of social learning in animals](https://doi.org/10.1111/brv.13086), argues that behavioural matching can also provide affiliation and integration benefits, not only improve environmental information. Future agents should therefore distinguish informational value from social-cohesion value instead of optimizing a single reward channel.
- Webster (2023), [Social learning in non-grouping animals](https://doi.org/10.1111/brv.12954), documents social learning and social-information use across diverse taxa and contexts, and stresses the distinction between learning and merely following a social cue. Future experiments should record whether information changes persistent internal models or only immediate behaviour.

These reviews are design guidance, not direct validation of this simulator. They support separating at least four outcomes in future experiments: individual task performance, collective decision quality, persistence/transmission of learned information, and social cohesion/integration.

### Next controlled experiment: information diversity and cascade resilience

The entropy-guard negative result shows that simply reducing message weight when local action diversity is low does not preserve post-shift performance. A better next experiment should manipulate the information carried by agents rather than treating population action entropy as a proxy for knowledge diversity. Candidate matched arms:
1. **Unfiltered consensus:** current mean-vector exchange baseline.
2. **Provenance-preserving exchange:** retain source identity and independent evidence counts rather than collapsing all peers into one mean.
3. **Minority-hypothesis reservoir:** preserve a bounded set of well-supported alternative action hypotheses even when they are not the current majority.
4. **Evidence-weighted correction:** allow local evidence after an environmental shift to override inherited/social evidence at a controlled rate.
5. **Cascade perturbation:** inject a deliberately misleading but internally consistent source into a subset of regions and measure spread, persistence and recovery.

Pre-register outcomes: post-shift task reward, recovery generations, false-cascade reach, time-to-correction, retained independent hypotheses, and per-region harm. Keep social-cohesion outcomes separate from informational accuracy. Use matched seeds, multiple environment maps and source-quality conditions. This design tests whether preserving independent evidence and correction pathways is more useful than simply preserving behavioural diversity.

## BIOINTELLIGENCE-005: information-cascade resilience

`information_cascade.py` introduces a separate controlled network experiment. Twelve abstract regions begin with a shared pre-shift preference; the environment then changes, and three separated source regions transmit a coordinated, deliberately misleading alternative signal for a bounded pulse. All conditions receive the same local evidence schedule, network, three-source pulse and deterministic seed.

Matched strategies:
1. `local_only`: no social messages.
2. `naive_diffusion`: blend the mean belief of immediate neighbours, allowing correlated copies of information to influence the average.
3. `provenance_deduplicated`: retain source identity and the latest timestamped record per origin, so the same origin is not counted repeatedly merely because its message was relayed along multiple paths.
4. `provenance_independent`: each source transmits only its own locally observed evidence, never a belief already altered by social messages.
5. `provenance_freshness_weighted`: deduplicated source records weighted by exponential recency decay (three-generation time constant).
6. `minority_reservoir`: provenance-deduplicated exchange with a small bounded reserve for the strongest non-majority hypothesis.
7. `evidence_priority`: increase the weight of local evidence after the environmental shift.

The benchmark records false-belief prevalence, mean false belief, target belief and cumulative reach of regions that ever prefer the misleading action. It uses 30 deterministic seeds and paired comparisons against naive diffusion. Raw per-region trajectories and aggregate/paired CSVs are uploaded as workflow artifacts. The experiment is intended to test cascade spread and correction, not to model real misinformation or animal communication.

A region's recovery generation is recorded only if it previously preferred the misleading action and later stops preferring it. Regions that never adopt the false preference are not incorrectly counted as having recovered.

### BIOINTELLIGENCE-005 first 30-seed pilot (five strategies)

The first successful 30-seed run used three separated misinformation sources, a four-generation pulse beginning at the environmental shift, and a twelve-region synthetic network. It compared the first five strategies before the freshness-weighted provenance arm was added.

| Strategy | Mean target belief after shift | Mean false belief after shift | Peak false-preference prevalence |
|---|---:|---:|---:|
| Local only | 0.7113 | 0.0175 | 0.0000 |
| Naive diffusion | 0.5882 | 0.1328 | 0.0444 |
| Provenance deduplicated | 0.4650 | 0.1063 | 0.0000 |
| Minority reservoir | 0.5179 | 0.1124 | 0.0000 |
| Evidence priority | 0.8211 | 0.0702 | 0.0167 |

Paired seed-level comparisons against naive diffusion show that evidence priority increased mean post-shift target belief by 0.2329 (95% CI 0.2320–0.2337) and reduced mean false belief by 0.0627 (95% CI -0.0635 to -0.0619). The simple provenance-deduplicated condition reduced false belief by 0.0266 (95% CI -0.0271 to -0.0260) but reduced target belief by 0.1232 (95% CI -0.1240 to -0.1224). In this implementation, equal-weight averaging of all unique sources retained stale information and slowed adaptation. This is why source identity alone is not enough: information age and current evidence quality also matter.

False-preference spread was limited even under the coordinated pulse: naive diffusion reached a mean 4.72% of regions cumulatively, and its peak false-preference prevalence was 4.44%. Mean false belief is therefore an important earlier warning signal than a binary count of regions that switch their preferred action. The intervention called evidence priority is a task-specific increase in local evidence weight after a detected environmental change; it is not a biological trust mechanism.

These are initial pilot results, not final conclusions. The next run adds freshness-weighted provenance to test whether deduplicating sources while discounting old records can reduce false influence without preserving obsolete beliefs. All findings remain specific to this simulator, topology, source placement, pulse duration and abrupt shift; the intervals are exploratory and unadjusted for multiple comparisons.

### BIOINTELLIGENCE-005 freshness-weighting follow-up

The next six-strategy 30-seed run added exponential recency weighting to the deduplicated source records. It produced mean post-shift target belief 0.4836 and mean false belief 0.1087, compared with 0.5882 and 0.1328 for naive diffusion. The paired difference versus naive diffusion was -0.1046 for target belief (95% CI -0.1052 to -0.1039) and -0.0241 for false belief (95% CI -0.0246 to -0.0236). It also recorded zero false-preference reach in this run.

Freshness weighting therefore only modestly changed the provenance result and did not resolve the adaptation penalty. In this simulator, all regions continuously refresh their local messages, so message age alone does not distinguish independent evidence from socially contaminated estimates. This motivated a seventh arm, `provenance_independent`, which transmits only each source's locally observed evidence and never a belief already altered by social messages. ### BIOINTELLIGENCE-005 independent-evidence follow-up

The seven-strategy benchmark completed successfully in GitHub Actions (run 74). The new `provenance_independent` arm transmits each region's estimate derived only from its own local observations; social updates are never fed back into that source's record.

It achieved mean post-shift target belief 0.6147 and mean false belief 0.0589, with zero false-preference reach across the 30-seed run. Against naive diffusion, the paired target-belief difference was +0.0265 (95% CI 0.0257–0.0274), and the paired mean-false-belief difference was -0.0739 (95% CI -0.0745 to -0.0733). Against the original provenance-deduplicated arm, independent evidence increased target belief by 0.1498 (95% CI 0.1491–0.1505) and reduced false belief by 0.0474 (95% CI -0.0479 to -0.0468).

This is consistent with a specific mechanism-level explanation: deduplicating source identities is insufficient if a source's message already contains information copied from other agents. Preserving each source's locally acquired evidence avoids repeatedly treating socially relayed estimates as independent observations. This arm did not outperform evidence priority on target belief (0.6147 versus 0.8211), but it had lower mean false belief (0.0589 versus 0.0702) and zero false-preference reach in this run. These trade-offs require replication across source placements, pulse strengths, network topologies and environment shifts; the result is not a general claim about biological social learning.

## BIOINTELLIGENCE-006 research design

The next research programme is a multigenerational cultural-network experiment, grounded in evidence on parent-to-young migration learning, cetacean vocal and foraging traditions, multilevel societies, social-network/culture co-evolution and the distinct informational versus social functions of conformity. The full proposed model, hypotheses, factors, outcomes, controls and staged implementation plan are in [BIOINTELLIGENCE-006_RESEARCH_DESIGN.md](BIOINTELLIGENCE-006_RESEARCH_DESIGN.md). It is a design document only; implementation and empirical results do not yet exist.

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
