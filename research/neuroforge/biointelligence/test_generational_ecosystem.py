import unittest

from generational_ecosystem import Agent, run_experiment, shifted_rewards


class GenerationalEcosystemTests(unittest.TestCase):
    def test_agent_learns_high_reward_arm(self):
        import random
        agent = Agent.born(None)
        agent.learn((0.05, 0.95, 0.05), 3000, 0.05, random.Random(3))
        self.assertEqual(agent.preferred_action, 1)
        self.assertGreater(agent.mean_reward, 0.75)

    def test_inherited_memory_is_copied_not_shared(self):
        parent_values, parent_counts = [0.1, 0.8, 0.2], [2, 20, 1]
        child = Agent.born((parent_values, parent_counts))
        child.values[1] = 0.0
        self.assertEqual(parent_values[1], 0.8)
        self.assertEqual(child.counts, [2, 8, 1])

    def test_environment_shift_changes_optimal_arm(self):
        base = (0.8, 0.3, 0.2)
        shifted = shifted_rewards(base, 5, 5)
        self.assertEqual(max(range(3), key=lambda i: base[i]), 0)
        self.assertEqual(max(range(3), key=lambda i: shifted[i]), 1)

    def test_experiment_is_reproducible(self):
        a = run_experiment(generations=4, population_size=8,
                           episodes_per_agent=10, seed=11, shift_generation=2)
        b = run_experiment(generations=4, population_size=8,
                           episodes_per_agent=10, seed=11, shift_generation=2)
        self.assertEqual(a, b)

    def test_all_four_arms_and_habitats_are_present(self):
        rows = run_experiment(generations=2, population_size=8,
                              episodes_per_agent=5, seed=2, shift_generation=1)
        self.assertEqual(len(rows), 2 * 4 * 3)
        self.assertEqual({r["strategy"] for r in rows},
                         {"individual", "social", "inheritance", "social_inheritance"})

    def test_invalid_parameters_fail_fast(self):
        with self.assertRaises(ValueError):
            run_experiment(population_size=2)


if __name__ == "__main__":
    unittest.main()
