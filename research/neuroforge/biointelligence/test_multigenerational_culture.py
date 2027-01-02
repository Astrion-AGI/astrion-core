import unittest

from multigenerational_culture import (
    DOMAINS,
    NETWORK_STRUCTURES,
    TRANSMISSION_CONDITIONS,
    run_multigenerational_experiment,
)


class MultigenerationalCultureTests(unittest.TestCase):
    def test_deterministic_for_fixed_seed_and_condition(self):
        kwargs = dict(generations=6, shift_generation=3, seed=17,
                      transmission="mixed", network="fission_fusion")
        self.assertEqual(run_multigenerational_experiment(**kwargs),
                         run_multigenerational_experiment(**kwargs))

    def test_all_domains_and_agent_age_classes_are_recorded(self):
        rows = run_multigenerational_experiment(
            generations=5, shift_generation=2, seed=3,
            innovation_rate=0.2,
        )
        self.assertEqual({row["domain"] for row in rows}, set(DOMAINS))
        self.assertTrue({"elder", "adult", "juvenile"}.issubset(
            {row["age_class"] for row in rows}
        ))
        self.assertTrue(all(row["reward"] in (0, 1) for row in rows))

    def test_vertical_transmission_uses_parent_source(self):
        rows = run_multigenerational_experiment(
            generations=5, shift_generation=2, seed=9,
            transmission="vertical", network="modular",
            innovation_rate=0.15,
        )
        transmitted = [
            row for row in rows
            if row["generation"] >= 1
            and row["age_class"] == "juvenile"
            and row["transmission_channel"] == "vertical"
        ]
        self.assertTrue(transmitted)
        self.assertTrue(all(row["source_id"] == row["parent_id"] for row in transmitted))

    def test_every_condition_and_network_runs(self):
        for condition in TRANSMISSION_CONDITIONS:
            for network in NETWORK_STRUCTURES:
                rows = run_multigenerational_experiment(
                    generations=4, shift_generation=2, seed=11,
                    transmission=condition, network=network,
                    innovation_rate=0.2,
                )
                self.assertTrue(rows)
                self.assertEqual({row["environment_phase"] for row in rows},
                                 {"pre_shift", "post_shift"})

    def test_invalid_configuration_rejected(self):
        with self.assertRaises(ValueError):
            run_multigenerational_experiment(generations=1)
        with self.assertRaises(ValueError):
            run_multigenerational_experiment(transmission="unknown")
        with self.assertRaises(ValueError):
            run_multigenerational_experiment(network="unknown")
        with self.assertRaises(ValueError):
            run_multigenerational_experiment(innovation_rate=1.1)


if __name__ == "__main__":
    unittest.main()
