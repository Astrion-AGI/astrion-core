# BIOINTELLIGENCE-006 — Multigenerational cultural networks and adaptive movement

**Status:** research design; not yet implemented or tested.  
**Programme:** ASTRION NEUROFORGE / ANEL.  
**Purpose:** move beyond one-step global message exchange toward a controlled model of how knowledge is learned, retained, moved between groups, and revised across generations.

## Research question

How do transmission route (vertical, horizontal, oblique, or mixed) and social-network structure (stable modules, fission-fusion associations, or inter-group mixing) interact to preserve useful knowledge while allowing populations to adapt when environments change?

This question is motivated by documented animal systems, not by an assumption that a single artificial model can reproduce them.

## Empirical grounding

1. **Migration knowledge can be socially inherited.** Byholm et al. (2022) report that Caspian tern family groups migrate with young birds, and that subadults later retain routes first travelled with parents. This supports modelling migration knowledge as acquired through travel with experienced individuals, while keeping genetic and cultural contributions conceptually separate. [Nature Communications](https://www.nature.com/articles/s41467-022-29300-w).
2. **Cultural transmission can contribute to multilevel societies.** Cantor et al. (2015) combine an 18-year sperm-whale dataset with agent-based modelling and report that culturally transmitted vocal patterns can help explain clan-level structure. This motivates nested social units and links between cultural similarity and association, rather than a single flat population. [Nature Communications](https://www.nature.com/articles/ncomms9091).
3. **Cetacean culture spans more than vocal behaviour.** A review of gene–culture coevolution in whales and dolphins describes socially acquired foraging, diet, movement, habitat use, vocalizations and social behaviours, and distinguishes vertical parent-offspring transmission from peer transmission. [Open-access review](https://pmc.ncbi.nlm.nih.gov/articles/PMC5544266/).
4. **Social networks and culture can co-evolve.** A review of cetacean culture and social networks describes cases where learned behaviours spread along social-network ties and where cultural similarity is associated with preferential association. This motivates measuring both network structure and cultural transmission rather than treating the network as fixed. [PubMed record](https://pubmed.ncbi.nlm.nih.gov/23569288/).
5. **Migration is multiscale.** A review of animal movement in birds and mammals describes social learning from parents and experienced older individuals, including evidence that juveniles can benefit from travelling with older, experienced birds. [Frontiers in Ecology and Evolution](https://www.frontiersin.org/journals/ecology-and-evolution/articles/10.3389/fevo.2021.724887/full).
6. **Conformity may have informational and social functions.** Harrison et al. (2024) review evidence that behavioural matching can support affiliation and social integration as well as information acquisition. Therefore social cohesion must be measured separately from task accuracy; it must not be silently treated as an information-quality reward. [Biological Reviews](https://besjournals.onlinelibrary.wiley.com/doi/10.1111/brv.13086).
7. **Social learning is not limited to permanently group-living species.** Webster (2023) reviews social learning and social-information use across non-grouping taxa, supporting experiments that vary exposure and network opportunity instead of assuming that all learning requires stable group membership. [Biological Reviews](https://onlinelibrary.wiley.com/doi/10.1111/brv.12954).
8. **Collective behaviour spans timescales.** Ioannou & Laskowski (2023) call for connecting rapid interactions with ontogeny and evolution, reinforcing the need for repeated generations and longitudinal measures. [Philosophical Transactions B](https://doi.org/10.1098/rstb.2022.0059).

These studies provide biological motivation and design constraints. They do not validate the proposed artificial model.

## Proposed model

### Population structure

- Six to twelve abstract groups, each containing adults, juveniles and older experienced agents.
- Individuals have persistent identities and bounded episodic/semantic memory.
- Social ties have explicit strength and duration; ties can persist, weaken or change.
- Groups are nested into larger communities. A community can contain several local groups with different learned traditions.
- Fission-fusion events temporarily change association patterns without automatically deleting individual memory.
- Migration is movement between abstract habitat nodes along routes with changing resource and hazard conditions.

### Transmission channels

- **Vertical:** parent or caregiver to offspring.
- **Oblique:** experienced non-parent adult to juvenile.
- **Horizontal:** peer-to-peer learning among contemporaries.
- **Mixed:** all channels available with controlled exposure and costs.
- **Individual innovation:** new knowledge acquired without social input.

Each transmitted item records source identity, time, confidence/evidence, domain and transmission path. Repeated copies of the same originating information must not be counted as independent evidence.

### Cultural domains

Start with two domains rather than a large unconstrained behaviour space:

1. **Movement knowledge:** route segments, seasonal timing cues and hazard avoidance.
2. **Foraging knowledge:** local resource-use strategies and their environmental conditions.

A later extension may add vocal/cultural identifiers, but those should initially affect communication or affiliation only if that effect is separately specified and tested.

### Environmental conditions

- Stable environment.
- Abrupt route or resource shift.
- Gradual drift.
- Recurring seasonal change.
- Localized disturbance affecting only some groups.
- Misleading information introduced through one or more known sources.

All conditions use matched seeds and resource budgets. Environment maps and social topologies must be independently varied, not generated from a single fixed assignment.

## Experimental factors

| Factor | Conditions |
|---|---|
| Transmission | individual-only; vertical; horizontal; oblique; mixed |
| Social structure | stable modular groups; fission-fusion; high inter-group mixing |
| Knowledge source | accurate; noisy; stale; deliberately misleading |
| Memory | no inheritance; episodic transfer; compressed rule transfer; decay |
| Environmental change | stable; abrupt; gradual; recurring |
| Innovation | fixed low rate; adaptive exploration; no innovation control |

Do not run the full factorial immediately. First use a preregistered fractional design to isolate the effects of transmission route and network structure, then expand only where interactions are supported.

## Primary outcomes

Keep distinct outcome families separate:

- **Individual competence:** route efficiency and foraging reward for each agent.
- **Collective performance:** group-level success, coordination failures and recovery time after change.
- **Cultural persistence:** retention of useful knowledge across generations and after the loss of experienced individuals.
- **Transmission structure:** source diversity, vertical/horizontal/oblique transmission proportions, network reach and transmission delay.
- **Adaptation:** time to discover and spread a better route or foraging strategy.
- **Cascade resilience:** spread and persistence of stale or misleading information, and time to correction.
- **Cultural diversity:** number and entropy of independently originated strategies, not merely action-choice diversity.
- **Social cohesion:** association stability, affiliation and group integration, measured independently from task reward.

No single composite “intelligence score” should be used. A strategy may improve cohesion while reducing exploration, or preserve old knowledge while slowing adaptation; those trade-offs should remain visible.

## Hypotheses to test, not assume

- **H1 — Vertical/oblique retention:** vertical and oblique channels may preserve long-horizon route knowledge better than horizontal-only transmission when experienced individuals hold useful information.
- **H2 — Horizontal speed/cascade trade-off:** horizontal exchange may spread innovations quickly but can also amplify correlated errors or stale information.
- **H3 — Modularity/diversity trade-off:** modular groups may preserve distinct local traditions and limit system-wide cascades, while slowing useful cross-group adaptation.
- **H4 — Fission-fusion mixing:** temporary inter-group associations may increase access to novel information without requiring permanent population mixing.
- **H5 — Social versus informational conformity:** some behavioural matching may persist because it supports affiliation or integration even when it is not the locally highest-reward action.

A hypothesis is not supported merely because a metric moves in the predicted direction in one parameter setting. Require matched controls, multiple seeds, robustness checks and independent task variants.

## Critical controls and failure checks

- Equalize total learning opportunities and communication budgets across transmission conditions.
- Separate source identity from message copies; deduplicate evidence by origin.
- Include no-social-learning and no-innovation controls.
- Include source-removal experiments to test dependence on experienced individuals.
- Include source-quality and misinformation dose-response conditions.
- Test whether results survive alternative topologies and environmental assignments.
- Measure harms by group and individual; global means must not hide groups that fail.
- Prevent future-information leakage: agents may only use observations available at that simulated time.
- Pre-register primary contrasts and correct for multiple testing in confirmatory phases.
- Keep biological claims tied to the relevant species and evidence; toy agents are not biological equivalents.

## Implementation sequence

1. Build a deterministic, standard-library-only model of persistent individuals, age classes, group membership and explicit parent/peer links.
2. Add vertical, horizontal and oblique transmission as separate modules with equalized budgets.
3. Validate that information provenance and timestamps are conserved and no future information leaks.
4. Add route/foraging environments and controlled environmental shifts.
5. Add fission-fusion and group-level association dynamics.
6. Run small unit tests, then a 30-seed pilot with raw individual-level data.
7. Inspect per-group and per-individual harm, not only aggregate reward.
8. Expand to additional network and environment conditions only after the pilot is stable.

## Interpretation boundary

The purpose is to identify computational principles worth testing, not to reproduce or explain the full intelligence of whales, birds, dolphins, or any other species. The empirical systems differ in sensory ecology, life history, social organization, development and evolutionary history. Any artificial mechanism must be described as an abstraction and compared with the relevant evidence rather than labelled biologically equivalent.
