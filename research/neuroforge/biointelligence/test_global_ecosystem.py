import unittest

from global_ecosystem import ENVIRONMENT_MAPS, ENVIRONMENTS, GLOBAL_REGIONS, ROUTES, run_global_experiment


class GlobalEcosystemTests(unittest.TestCase):
    def test_global_network_has_connected_regions(self):
        neighbours = {name: set() for name in GLOBAL_REGIONS}
        for a, b in ROUTES:
            neighbours[a].add(b)
            neighbours[b].add(a)
        self.assertTrue(all(neighbours.values()))

    def test_experiment_covers_every_region_and_strategy(self):
        rows = run_global_experiment(generations=3, population_per_region=4,
                                     episodes_per_agent=3, shift_generation=1)
        strategies = {
            "global_isolated", "global_migration_reset", "global_migration_memory",
            "global_communication", "global_broadcast", "global_random_peer",
            "global_bandwidth_limited", "global_adaptive_similarity", "global_adaptive_diversity",
            "global_noisy_communication", "global_selective_trust", "global_entropy_guard",
        }
        self.assertEqual(len(rows), len(strategies) * len(GLOBAL_REGIONS) * 3)
        self.assertEqual({r["strategy"] for r in rows}, strategies)
        self.assertEqual({r["region"] for r in rows}, set(GLOBAL_REGIONS))
        self.assertTrue(all(1 <= r["distinct_preferred_actions"] <= 3 for r in rows))
        self.assertTrue(all(-1e-12 <= r["preferred_action_entropy"] <= 1 + 1e-12 for r in rows))

    def test_population_is_conserved(self):
        rows = run_global_experiment(generations=4, population_per_region=6,
                                     episodes_per_agent=2, migration_fraction=0.3)
        self.assertTrue(all(r["population"] == 6 for r in rows))

    def test_all_conditions_are_deterministic(self):
        first = run_global_experiment(generations=4, population_per_region=4,
                                      episodes_per_agent=3, seed=19)
        second = run_global_experiment(generations=4, population_per_region=4,
                                       episodes_per_agent=3, seed=19)
        self.assertEqual(first, second)

    def test_environment_maps_are_balanced_and_cover_all_regions(self):
        for mapping in ENVIRONMENT_MAPS.values():
            self.assertEqual(set(mapping), set(GLOBAL_REGIONS))
            self.assertEqual(set(mapping.values()), set(ENVIRONMENTS))
            self.assertEqual({name: list(mapping.values()).count(name) for name in ENVIRONMENTS},
                             {"coastal": 4, "forest": 4, "grassland": 4})

    def test_alternative_environment_map_is_recorded(self):
        rows = run_global_experiment(generations=2, population_per_region=3,
                                     episodes_per_agent=2, environment_map="clustered")
        self.assertEqual({row["environment_map"] for row in rows}, {"clustered"})

    def test_invalid_environment_map_rejected(self):
        with self.assertRaises(ValueError):
            run_global_experiment(environment_map="unknown")

    def test_invalid_configuration_rejected(self):
        with self.assertRaises(ValueError):
            run_global_experiment(population_per_region=1)


if __name__ == "__main__":
    unittest.main()
