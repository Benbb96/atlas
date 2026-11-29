// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Keeps the Mac awake with `caffeinate` while an agent is still in its workflow.

use std::process::{Child, Command, Stdio};

use tokio::sync::broadcast::error::RecvError;

use crate::language::tr;
use crate::service::{AgentService, Event};

/// Holds the Mac awake from now on whenever an agent is on the board and not done: an agent
/// waiting for the master still has work left once he answers.
pub fn keep_awake_while_agents_work(service: AgentService) {
    // Tied to the daemon's process: caffeinate ends with it, even if it crashes.
    let pid = std::process::id().to_string();
    let mut assertion = Assertion::new(&["caffeinate", "-i", "-w", &pid]);
    let mut events = service.subscribe();
    tokio::spawn(async move {
        loop {
            match service.active_agent_count() {
                Ok(count) => assertion.hold(count > 0),
                Err(error) => tracing::warn!("{}", tr!("caffeinate : {error}", "caffeinate: {error}")),
            }
            // Only a change of an agent can change the count; a missed event is caught up the same way.
            loop {
                match events.recv().await {
                    Ok(Event::Agent(_) | Event::Archived(_)) | Err(RecvError::Lagged(_)) => break,
                    Ok(_) => {}
                    Err(RecvError::Closed) => return,
                }
            }
        }
    });
}

/// A command that holds a power assertion as long as it runs.
struct Assertion {
    command: Vec<String>,
    child: Option<Child>,
}

impl Assertion {
    fn new(command: &[&str]) -> Self {
        Self {
            command: command.iter().map(|part| (*part).to_owned()).collect(),
            child: None,
        }
    }

    /// Starts the command when it is wanted and not running, a run that ended by itself included;
    /// ends it when it is no longer wanted.
    fn hold(&mut self, is_wanted: bool) {
        if let Some(child) = &mut self.child
            && !matches!(child.try_wait(), Ok(None))
        {
            self.child = None;
        }
        match (is_wanted, self.child.is_some()) {
            (true, false) => self.start(),
            (false, true) => self.release(),
            _ => {}
        }
    }

    fn start(&mut self) {
        let (program, arguments) = self.command.split_first().expect("a command");
        match Command::new(program)
            .args(arguments)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
        {
            Ok(child) => self.child = Some(child),
            Err(error) => tracing::warn!("{}", tr!("{program} : {error}", "{program}: {error}")),
        }
    }

    fn release(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Drop for Assertion {
    fn drop(&mut self) {
        self.release();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn running_pid(assertion: &mut Assertion) -> Option<u32> {
        let child = assertion.child.as_mut()?;
        matches!(child.try_wait(), Ok(None)).then(|| child.id())
    }

    #[test]
    fn runs_the_command_only_while_it_is_wanted() {
        let mut assertion = Assertion::new(&["sleep", "30"]);
        assertion.hold(false);
        assert_eq!(running_pid(&mut assertion), None);
        assertion.hold(true);
        let first = running_pid(&mut assertion).expect("started");
        assertion.hold(true);
        assert_eq!(running_pid(&mut assertion), Some(first));
        assertion.hold(false);
        assert!(assertion.child.is_none());
    }

    #[test]
    fn starts_the_command_again_when_it_ended_by_itself() {
        let mut assertion = Assertion::new(&["sleep", "30"]);
        assertion.hold(true);
        let first = running_pid(&mut assertion).expect("started");
        let child = assertion.child.as_mut().expect("child");
        child.kill().expect("kill");
        child.wait().expect("wait");
        assertion.hold(true);
        let second = running_pid(&mut assertion).expect("started again");
        assert_ne!(first, second);
    }

    #[test]
    fn ends_the_command_when_dropped() {
        let mut assertion = Assertion::new(&["sleep", "30"]);
        assertion.hold(true);
        let pid = running_pid(&mut assertion).expect("started");
        drop(assertion);
        let status = Command::new("kill")
            .args(["-0", &pid.to_string()])
            .status()
            .expect("kill -0");
        assert!(!status.success(), "sleep {pid} still runs");
    }
}
