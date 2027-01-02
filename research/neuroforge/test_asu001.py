"""Deterministic tests for ASU-001; run: python -m unittest discover -s research/neuroforge."""
import math
import unittest

from asu001 import AdaptiveStatefulUnit, sigmoid


class ASU001Tests(unittest.TestCase):
    def test_sigmoid_is_stable_at_extremes(self):
        self.assertEqual(sigmoid(1000.0), 1.0)
        self.assertEqual(sigmoid(-1000.0), 0.0)

    def test_rejects_invalid_dimensions_and_configuration(self):
        with self.assertRaises(ValueError):
            AdaptiveStatefulUnit(0)
        with self.assertRaises(ValueError):
            AdaptiveStatefulUnit(2, leak=1.0)
        with self.assertRaises(ValueError):
            AdaptiveStatefulUnit(2).predict([1.0])

    def test_state_changes_prediction_and_reset_restores_sequence_start(self):
        unit = AdaptiveStatefulUnit(1, leak=0.8, initial_weight=0.0)
        first = unit.predict([0.0])
        second = unit.predict([0.0])
        self.assertGreater(second, first)
        unit.reset_state()
        self.assertAlmostEqual(unit.predict([0.0]), first)

    def test_training_updates_weights_and_threshold(self):
        unit = AdaptiveStatefulUnit(1, initial_weight=0.0)
        unit.train_step([1.0], 1.0)
        self.assertGreater(unit.weights[0], 0.0)
        self.assertLess(unit.threshold, 0.0)

    def test_frozen_threshold_is_unchanged(self):
        unit = AdaptiveStatefulUnit(1, train_threshold=False)
        before = unit.threshold
        unit.train_step([1.0], 1.0)
        self.assertEqual(unit.threshold, before)

    def test_parameter_count(self):
        self.assertEqual(AdaptiveStatefulUnit(3).parameter_count(), 4)


if __name__ == "__main__":
    unittest.main()
