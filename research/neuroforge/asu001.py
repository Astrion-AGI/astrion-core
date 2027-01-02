"""ASU-001: tiny adaptive stateful unit for controlled research experiments.

This is a transparent reference implementation, not a claim of algorithmic novelty.
Only Python's standard library is required.
"""
from __future__ import annotations

import math
from typing import Iterable, Optional


def sigmoid(value: float) -> float:
    """Numerically stable logistic sigmoid."""
    if value >= 0.0:
        z = math.exp(-value)
        return 1.0 / (1.0 + z)
    z = math.exp(value)
    return z / (1.0 + z)


class AdaptiveStatefulUnit:
    """Single sigmoid unit with leaky state and a trainable threshold.

    The caller controls sequence boundaries with reset_state(). Training is
    online and supervised. This intentionally small model makes its mechanics
    inspectable and easy to compare with stateless/frozen-threshold controls.
    """

    def __init__(
        self,
        input_size: int,
        *,
        leak: float = 0.5,
        learning_rate: float = 0.1,
        threshold_learning_rate: float = 0.1,
        initial_weight: float = 0.0,
        initial_threshold: float = 0.0,
        train_threshold: bool = True,
    ) -> None:
        if input_size <= 0:
            raise ValueError("input_size must be positive")
        if not 0.0 <= leak < 1.0:
            raise ValueError("leak must be in [0, 1)")
        if learning_rate <= 0.0 or threshold_learning_rate < 0.0:
            raise ValueError("learning rates must be positive (threshold may be zero)")
        self.weights = [float(initial_weight)] * input_size
        self.threshold = float(initial_threshold)
        self.leak = float(leak)
        self.learning_rate = float(learning_rate)
        self.threshold_learning_rate = float(threshold_learning_rate)
        self.train_threshold = bool(train_threshold)
        self.state = 0.0

    def reset_state(self) -> None:
        """Start a new independent sequence."""
        self.state = 0.0

    def predict(self, inputs: Iterable[float]) -> float:
        values = [float(value) for value in inputs]
        if len(values) != len(self.weights):
            raise ValueError("input length does not match input_size")
        drive = sum(weight * value for weight, value in zip(self.weights, values))
        output = sigmoid(self.leak * self.state + drive - self.threshold)
        self.state = output
        return output

    def train_step(self, inputs: Iterable[float], target: float) -> float:
        """Predict, then apply one online BCE gradient step; return prediction."""
        if not 0.0 <= target <= 1.0:
            raise ValueError("target must be in [0, 1]")
        values = [float(value) for value in inputs]
        prediction = self.predict(values)
        error = prediction - target
        # For sigmoid + binary cross-entropy, dL/du = prediction - target.
        self.weights = [
            weight - self.learning_rate * error * value
            for weight, value in zip(self.weights, values)
        ]
        if self.train_threshold:
            self.threshold += self.threshold_learning_rate * error
        return prediction

    def parameter_count(self) -> int:
        return len(self.weights) + 1
