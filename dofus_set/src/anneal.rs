pub trait Anneal<T> {
    type Error;

    fn accept_probability(energy_current: f64, energy_neighbour: f64, temperature: f64) -> f64 {
        if energy_neighbour < energy_current {
            1.0
        } else {
            core::f64::consts::E.powf(-(energy_neighbour - energy_current) / temperature)
        }
    }

    fn random(&self) -> f64;

    /// `progress` runs from just above 0 to 1 over the whole run.
    fn temperature(&self, progress: f64) -> f64;
    fn neighbour(&self, state: &T) -> Result<(T, f64), Self::Error>;
}

/// A simulated annealing run that can be advanced a few iterations at a time,
/// so callers can report progress and stop early. It remembers the best state
/// it has seen, which is never worse than the state it ends on.
#[derive(Clone, Debug)]
pub struct Annealing<T> {
    current: T,
    current_energy: f64,
    best: T,
    best_energy: f64,
    iteration: i64,
    total_iterations: i64,
}

impl<T: Clone> Annealing<T> {
    pub fn new(initial_state: T, initial_energy: f64, total_iterations: i64) -> Self {
        Annealing {
            current: initial_state.clone(),
            current_energy: initial_energy,
            best: initial_state,
            best_energy: initial_energy,
            iteration: 0,
            total_iterations: total_iterations.max(0),
        }
    }

    /// Runs up to `iterations` more iterations. Returns true once the run is finished.
    pub fn step<A: Anneal<T> + ?Sized>(
        &mut self,
        annealer: &A,
        iterations: i64,
    ) -> Result<bool, A::Error> {
        let end = (self.iteration + iterations.max(0)).min(self.total_iterations);
        let total = self.total_iterations as f64;

        // Work on locals so the hot loop isn't reading and writing through `self`.
        let mut current = self.current.clone();
        let mut current_energy = self.current_energy;
        let mut best_energy = self.best_energy;

        for iteration in self.iteration..end {
            let temperature = annealer.temperature((iteration as f64 + 1.0) / total);
            let (neighbour, neighbour_energy) = annealer.neighbour(&current)?;
            let acceptance_rate =
                A::accept_probability(current_energy, neighbour_energy, temperature);
            if acceptance_rate >= annealer.random() {
                current = neighbour;
                current_energy = neighbour_energy;
                if current_energy < best_energy {
                    best_energy = current_energy;
                    self.best = current.clone();
                }
            }
        }

        self.iteration = end.max(self.iteration);
        self.current = current;
        self.current_energy = current_energy;
        self.best_energy = best_energy;

        Ok(self.is_finished())
    }

    pub fn is_finished(&self) -> bool {
        self.iteration >= self.total_iterations
    }

    pub fn iteration(&self) -> i64 {
        self.iteration
    }

    pub fn total_iterations(&self) -> i64 {
        self.total_iterations
    }

    pub fn best(&self) -> &T {
        &self.best
    }

    pub fn best_energy(&self) -> f64 {
        self.best_energy
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    /// Minimise x^2 over the integers with a deterministic walk.
    struct Walk {
        calls: Cell<i64>,
    }

    impl Anneal<i64> for Walk {
        type Error = ();

        fn random(&self) -> f64 {
            0.5
        }

        fn temperature(&self, _progress: f64) -> f64 {
            // Hot enough that every uphill move is accepted.
            100.0
        }

        fn neighbour(&self, state: &i64) -> Result<(i64, f64), ()> {
            self.calls.set(self.calls.get() + 1);
            // Always step down, overshooting 0 so the final state is worse than the best.
            let next = state - 1;
            Ok((next, (next * next) as f64))
        }
    }

    #[test]
    fn keeps_best_state_and_stops_at_total() {
        let walk = Walk {
            calls: Cell::new(0),
        };
        let mut annealing = Annealing::new(3, 9.0, 10);

        assert!(!annealing.step(&walk, 4).unwrap());
        assert_eq!(annealing.iteration(), 4);
        assert!(annealing.step(&walk, 100).unwrap());
        assert_eq!(walk.calls.get(), 10);
        assert_eq!(*annealing.best(), 0);
        assert_eq!(annealing.best_energy(), 0.0);
    }
}
