import unittest

from information_cascade import REGIONS, STRATEGIES, run_cascade_experiment, summarise_cascade_rows


class InformationCascadeTests(unittest.TestCase):
    def test_all_strategies_cover_all_regions_and_generations(self):
        rows = run_cascade_experiment(generations=6, shift_generation=2,
                                      pulse_start=2, pulse_duration=2)
        self.assertEqual(len(rows), len(STRATEGIES) * len(REGIONS) * 6)
        self.assertEqual({row["strategy"] for row in rows}, set(STRATEGIES))
        self.assertEqual({row["region"] for row in rows}, set(REGIONS))

    def test_experiment_is_deterministic(self):
        kwargs = dict(generations=7, shift_generation=2, pulse_start=2,
                      pulse_duration=2, seed=41)
        self.assertEqual(run_cascade_experiment(**kwargs),
                         run_cascade_experiment(**kwargs))

    def test_local_only_does_not_receive_false_social_signal(self):
        rows = run_cascade_experiment(generations=8, shift_generation=2,
                                      pulse_start=2, pulse_duration=3)
        local = [row for row in rows if row["strategy"] == "local_only"]
        self.assertFalse(any(row["false_preferred"] for row in local))

    def test_summary_has_one_row_per_strategy_and_generation(self):
        rows = run_cascade_experiment(generations=5, shift_generation=2,
                                      pulse_start=2, pulse_duration=1)
        summary = summarise_cascade_rows(rows)
        self.assertEqual(len(summary), len(STRATEGIES) * 5)
        self.assertTrue(all(0 <= row["false_prevalence"] <= 1 for row in summary))
        self.assertTrue(all(0 <= row["ever_false_reach"] <= 1 for row in summary))

    def test_invalid_inputs_rejected(self):
        with self.assertRaises(ValueError):
            run_cascade_experiment(generations=1)
        with self.assertRaises(ValueError):
            run_cascade_experiment(source_regions=("unknown",))
        with self.assertRaises(ValueError):
            run_cascade_experiment(social_rate=1.5)


if __name__ == "__main__":
    unittest.main()
