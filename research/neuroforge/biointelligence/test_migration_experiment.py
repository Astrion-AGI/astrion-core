import unittest

from migration_experiment import run_migration_experiment


class MigrationExperimentTests(unittest.TestCase):
    def test_three_migration_conditions_and_habitats(self):
        rows = run_migration_experiment(generations=3, population_per_habitat=6,
                                        episodes_per_agent=4, seed=3,
                                        shift_generation=1)
        self.assertEqual(len(rows), 3 * 3 * 3)
        self.assertEqual({r["strategy"] for r in rows},
                         {"isolated", "migration_reset", "migration_exchange"})

    def test_reproducible(self):
        kwargs = dict(generations=3, population_per_habitat=6,
                      episodes_per_agent=4, seed=13, shift_generation=1)
        self.assertEqual(run_migration_experiment(**kwargs),
                         run_migration_experiment(**kwargs))

    def test_population_size_is_conserved(self):
        rows = run_migration_experiment(generations=5, population_per_habitat=7,
                                        episodes_per_agent=2, migration_fraction=0.3)
        self.assertTrue(all(r["episodes"] == 14 for r in rows))

    def test_invalid_migration_fraction(self):
        with self.assertRaises(ValueError):
            run_migration_experiment(migration_fraction=1.1)


if __name__ == "__main__":
    unittest.main()
