//! The calls to a writing service under way, each with what stops it. Commands run at the
//! same time: a stop may come before its call has started, which then stops as it starts.

use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard, PoisonError};

type Stop = Box<dyn FnOnce() + Send>;

/// By the id the page gave the call; `None` for one already stopped.
pub struct Calls(Mutex<BTreeMap<String, Option<Stop>>>);

impl Calls {
    pub const fn new() -> Self {
        Self(Mutex::new(BTreeMap::new()))
    }

    fn lock(&self) -> MutexGuard<'_, BTreeMap<String, Option<Stop>>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// A call starts; it is stopped at once if that was asked for meanwhile.
    pub fn start(&self, id: &str, stop: impl FnOnce() + Send + 'static) {
        let mut calls = self.lock();
        if matches!(calls.get(id), Some(None)) {
            drop(calls); // stopping may take a moment
            stop();
        } else {
            calls.insert(id.into(), Some(Box::new(stop)));
        }
    }

    pub fn end(&self, id: &str) {
        self.lock().remove(id);
    }

    /// Stops a call, now or as it starts.
    pub fn stop(&self, id: &str) {
        let stop = self.lock().insert(id.into(), None).flatten();
        if let Some(stop) = stop {
            stop();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn counter() -> (Arc<AtomicUsize>, impl FnOnce() + Send + 'static) {
        let count = Arc::new(AtomicUsize::new(0));
        let stopped = count.clone();
        (count, move || {
            stopped.fetch_add(1, Ordering::SeqCst);
        })
    }

    #[test]
    fn stops_a_running_call_once() {
        let calls = Calls::new();
        let (count, stop) = counter();
        calls.start("a", stop);
        calls.stop("b");
        assert_eq!(count.load(Ordering::SeqCst), 0);
        calls.stop("a");
        calls.stop("a");
        assert_eq!(count.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn a_stop_that_comes_first_is_kept() {
        let calls = Calls::new();
        let (count, stop) = counter();
        calls.stop("a");
        calls.start("a", stop);
        assert_eq!(count.load(Ordering::SeqCst), 1);
    }
}
