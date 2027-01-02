# ASTRION NEUROFORGE

**Status:** Research programme initiated; first algorithm candidate is experimental and unvalidated.  
**Parent research pillar:** ASTRION Neural Evolution Laboratory (ANEL).  
**Mission:** investigate original neural computation and learning mechanisms, reproduce relevant baselines, and turn only validated results into useful technology.

NEUROFORGE is the research-and-engineering programme name. ANEL remains the existing foundational research pillar in the ASTRION charter; this document does not replace or rename it.

## Research rules

1. Novelty is a question to investigate, never an assumption. Search prior work before making a novelty claim.
2. Every proposed mechanism needs a mathematical specification, executable reference implementation, baseline, ablation, reproducible tests, and compute accounting.
3. Separate toy-task feasibility from general capability. Passing a small test is not evidence of AGI.
4. Prefer small CPU experiments and open tools. No paid APIs, datasets, subscriptions, cloud compute, or model training spend without founder approval.
5. Preserve failed results and report negative findings.
6. Do not train on private/customer data without explicit lawful permission and a documented purpose.
7. No autonomous weight updates to deployed systems. Research experiments remain isolated and reviewable.

## Initial workstream: Adaptive Stateful Unit (ASU-001)

Question: can a simple neuron with a persistent leaky state and an independently learned threshold improve performance on tasks where recent input history matters, compared with a matched stateless neuron?

The initial candidate is deliberately modest:
- weighted input drive;
- leaky internal state;
- sigmoid output;
- supervised gradient updates for weights and threshold.

This combines known ingredients from recurrent neurons and adaptive-threshold models. **It is not claimed to be novel.** The research contribution, if any, must come from a precisely specified variant and evidence of a useful advantage over strong, matched baselines.

### Equations

For input vector (x_t), previous state (s_{t-1}), weights (w), leak coefficient (lambda), and threshold (	heta):

[
u_t = lambda s_{t-1} + w^T x_t - 	heta
]

[
y_t = sigma(u_t), qquad s_t = y_t
]

For binary target (d_t), use binary cross-entropy. The online gradients are:

[
delta_t = (y_t-d_t)
]

[
w leftarrow w - eta_w delta_t x_t
]

[
	heta leftarrow 	heta + eta_	heta delta_t
]

The state is reset explicitly between independent sequences. The baseline sets (lambda=0); an ablation freezes the threshold. These controls help isolate whether state and threshold adaptation matter.

## First experiment plan

1. Unit-test numerical stability, dimensions, state reset, and deterministic updates.
2. Train on a small synthetic sequence classification task where the label depends on an earlier input.
3. Compare:
   - ASU with state and trainable threshold;
   - stateless unit ((lambda=0));
   - stateful unit with frozen threshold;
   - a parameter-matched conventional recurrent baseline in a later experiment.
4. Use fixed train/validation/test splits and multiple seeds before drawing conclusions.
5. Report accuracy, loss, parameter count, training steps, wall-clock time, and peak memory.
6. Run ablations and test distribution shifts.

### Initial acceptance criteria

- All deterministic unit tests pass.
- The model learns the synthetic task above chance on held-out sequences.
- Improvement over the stateless baseline is replicated across multiple seeds.
- The gain survives parameter/compute matching and ablation.
- Results include code, configuration, seed, and raw metrics.

Failure to beat the baseline is a useful result: revise or reject the hypothesis rather than increase model size blindly.

## Reverse-AI-engineering track

Use public papers, open-source implementations, model cards, published weights, and permitted black-box evaluations. Reproduce observable capabilities and failure modes. Do not attempt unauthorized access to proprietary weights, training data, internal systems, or confidential implementation details.

## Immediate next steps

- [x] Create NEUROFORGE research workspace.
- [x] Specify the first neuron candidate and controls.
- [ ] Implement a sequence benchmark and conventional baselines.
- [ ] Run multi-seed CPU experiments.
- [ ] Review prior art before any novelty claim.
- [ ] Decide whether evidence justifies a second iteration.

## Current conclusion

ASU-001 is a research hypothesis and reference implementation target—not a new proven algorithm, not a commercial product, and not AGI.