# NEUROFORGE Reverse AI Engineering — Research Memo 001

**Status:** Initial public-literature survey; hypotheses only.  
**Date:** 2027-01-02  
**Parent:** ASTRION Neural Evolution Laboratory (ANEL)  
**Disclosure:** This memo is suitable for the public repository. It contains no confidential ASTRION invention details.

## 1. Mission and boundaries

Study existing AI systems through:
- public research papers and technical reports;
- openly released source code and model implementations;
- model cards, documented configurations, and openly licensed weights;
- controlled black-box input/output experiments on systems we are permitted to use;
- reproducible capability, robustness, memory, and efficiency benchmarks.

This is reverse engineering of observable mechanisms and documented implementations—not unauthorized extraction. Do not seek private weights, training data, credentials, hidden endpoints, proprietary source, or confidential implementation details. Respect licenses, terms, privacy, rate limits, and safety constraints.

## 2. Initial architecture landscape

### A. Transformer family

Primary reference: Vaswani et al., *Attention Is All You Need* (2017), https://arxiv.org/abs/1706.03762

Core documented idea: self-attention allows sequence positions to exchange information directly; the original architecture replaces recurrence and convolution in its sequence-transduction design. The paper reports improved translation quality and parallelizability in its evaluated setting.

Research questions:
- What information is represented in token states at different layers?
- How do attention heads and MLP blocks contribute to observable behavior?
- How do context length, position, and retrieval distance affect performance?
- What are the quality, latency, memory, and compute trade-offs?

Interpretation caution: attention visualizations alone do not establish causal explanations of model behavior.

### B. Selective state-space family (Mamba)

Primary reference: Gu and Dao, *Mamba: Linear-Time Sequence Modeling with Selective State Spaces* (2023), https://arxiv.org/abs/2312.00752

Core documented idea: state-space parameters depend on the input, enabling selective propagation or forgetting of information; the authors describe a hardware-aware recurrent algorithm and linear sequence-length scaling.

Research questions:
- Which selective-state behaviors explain performance on discrete sequence tasks?
- What are the practical memory/latency trade-offs at equal parameter counts?
- How robust is retention when distractors and sequence lengths increase?

### C. Recurrent/parallel hybrid family (RWKV)

Primary reference: Peng et al., *RWKV: Reinventing RNNs for the Transformer Era* (2023), https://arxiv.org/abs/2305.13048

Core documented idea: the architecture is formulated for parallel training and recurrent inference, targeting a different efficiency trade-off from standard attention.

Research questions:
- What information survives in recurrent state over long sequences?
- How do recurrent inference and parallel training compare under matched conditions?
- Which task families expose forgetting, interference, or state bottlenecks?

## 3. Cross-family comparison protocol

Do not compare headline scores from unrelated papers as if they were controlled experiments. Build a small, local, CPU-feasible test suite and record:

1. Task definition, dataset provenance/license, train/validation/test split.
2. Exact model implementation, version/commit, configuration and parameter count.
3. Random seeds, optimizer, training steps, and stopping rule.
4. Accuracy or task-specific quality, loss, calibration where relevant.
5. Wall-clock time, peak memory, tokens/steps per second, and inference latency.
6. Context length, retrieval distance, distractor sensitivity, and distribution shift.
7. Failures, uncertainty, and deviations from the protocol.

Use multiple seeds and matched data, parameter budgets, and compute budgets where feasible. Separate training-time and inference-time measurements. Do not infer internal reasoning from fluent answers alone.

## 4. Black-box experiment design

For models whose internals are not publicly available, record only observable behavior:
- fixed, versioned prompt suites;
- repeated trials to estimate stochastic variation;
- controlled changes to one factor at a time;
- task families for recall, delayed recall, compositional generalization, counting, instruction following, and robustness;
- exact timestamps, model/version labels, settings, and outputs;
- no personal or sensitive data.

A black-box result supports a claim about observed behavior under tested conditions—not a claim about hidden architecture, training data, or internal reasoning.

## 5. Initial hypotheses for NEUROFORGE

H1: Different memory mechanisms may dominate at different sequence lengths and task structures.

H2: Selective retention and controlled forgetting may be more useful than simply increasing persistent state.

H3: A useful architecture may combine complementary mechanisms rather than replace one family wholesale.

H4: Better benchmark performance must survive parameter-, data-, and compute-matched comparisons.

These are testable hypotheses, not discoveries.

## 6. Research sequence

- [x] Establish the reverse-engineering scope and safety boundary.
- [x] Identify three architecture families and primary papers.
- [ ] Extract comparable mechanisms from primary papers and open implementations.
- [ ] Select one openly licensed, CPU-runnable reference implementation per family.
- [ ] Define a common toy benchmark with delayed recall, distractors, and generalization.
- [ ] Reproduce reference behavior before modifying any architecture.
- [ ] Run controlled ablations and record negative results.
- [ ] Identify a concrete limitation that could motivate a new NEUROFORGE mechanism.
- [ ] Keep potentially protectable inventions in an access-controlled private workspace before any public disclosure.

## 7. Sources

- Vaswani et al. (2017), https://arxiv.org/abs/1706.03762
- Gu & Dao (2023), https://arxiv.org/abs/2312.00752
- Peng et al. (2023), https://arxiv.org/abs/2305.13048
- Vig & Belinkov (2019), *Analyzing the Structure of Attention in a Transformer Language Model*, https://arxiv.org/abs/1906.04284

## 8. Current conclusion

The literature demonstrates multiple successful ways to process sequence information: global content-based attention, input-selective state-space dynamics, and recurrent/parallel hybrids. It does not establish one universally best architecture or a direct recipe for AGI. NEUROFORGE's next task is to reproduce a small set of observable capabilities under controlled conditions, then identify a precise, evidence-backed research gap.
