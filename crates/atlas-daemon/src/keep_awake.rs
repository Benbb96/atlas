// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Keeps the machine awake with `caffeinate` while an agent is still in its workflow.

use std::io::ErrorKind;
use std::process::{Child, Command, Stdio};

use tokio::sync::broadcast::error::RecvError;

use crate::language::tr;
use crate::process_tree::TreeKiller;
use crate::service::{AgentService, Event};

/// The command that holds the machine awake until it is ended, tied to the daemon's process so it
/// ends with it, even after a crash. macOS ships `caffeinate`; on Linux it comes with caffeine and
/// runs a command, here one that waits for the daemon. Windows has none.
fn assertion_command() -> Option<Vec<String>> {
    let pid = std::process::id().to_string();
    let command: &[&str] = if cfg!(target_os = "macos") {
        &["caffeinate", "-i", "-w", &pid]
    } else if cfg!(target_os = "linux") {
        &["caffeinate", "tail", &format!("--pid={pid}"), "-f", "/dev/null"]
    } else {
        return None;
    };
    Some(command.iter().map(|part| (*part).to_owned()).collect())
}

/// Holds the machine awake from now on whenever an agent is on the board and not done: an agent
/// waiting for the master still has work left once he answers.
pub fn keep_awake_while_agents_work(service: AgentService) {
    let Some(command) = assertion_command() else {
        return;
    };
    let mut assertion = Assertion::new(command);
    let mut events = service.subscribe();
    tokio::spawn(async move {
        loop {
            match service.active_agent_count() {
                Ok(count) => service.set_keeping_awake(assertion.hold(count > 0)),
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
    running: Option<(Child, TreeKiller)>,
    /// The command is not installed: asked again at each change, it would only fail again.
    is_missing: bool,
}

impl Assertion {
    fn new(command: Vec<String>) -> Self {
        Self {
            command,
            running: None,
            is_missing: false,
        }
    }

    /// Starts the command when it is wanted and not running, a run that ended by itself included;
    /// ends it when it is no longer wanted. Returns whether it runs now.
    fn hold(&mut self, is_wanted: bool) -> bool {
        if let Some((child, killer)) = &mut self.running
            && !matches!(child.try_wait(), Ok(None))
        {
            killer.disarm();
            self.running = None;
        }
        match (is_wanted, self.running.is_some()) {
            (true, false) => self.start(),
            (false, true) => self.release(),
            _ => {}
        }
        self.running.is_some()
    }

    fn start(&mut self) {
        if self.is_missing {
            return;
        }
        let Some((program, arguments)) = self.command.split_first() else {
            return;
        };
        let mut command = Command::new(program);
        command
            .args(arguments)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        // Its own group, ended as one: on Linux `caffeinate` runs the command that waits.
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        match command.spawn() {
            Ok(child) => {
                let killer = TreeKiller::new(Some(child.id()));
                self.running = Some((child, killer));
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {
                self.is_missing = true;
                tracing::info!(
                    "{}",
                    tr!(
                        "{program} n'est pas installé : la machine peut se mettre en veille pendant que les agents travaillent",
                        "{program} is not installed: the machine may sleep while the agents work"
                    )
                );
            }
            Err(error) => tracing::warn!("{}", tr!("{program} : {error}", "{program}: {error}")),
        }
    }

    fn release(&mut self) {
        if let Some((mut child, killer)) = self.running.take() {
            drop(killer);
            let _ = child.wait();
        }
    }
}

impl Drop for Assertion {
    fn drop(&mut self) {
        self.release();
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn sleeping() -> Assertion {
        Assertion::new(vec!["sleep".to_owned(), "30".to_owned()])
    }

    fn running_pid(assertion: &mut Assertion) -> Option<u32> {
        let (child, _) = assertion.running.as_mut()?;
        matches!(child.try_wait(), Ok(None)).then(|| child.id())
    }

    fn is_alive(pid: u32) -> bool {
        Command::new("kill")
            .args(["-0", &pid.to_string()])
            .stderr(Stdio::null())
            .status()
            .expect("kill -0")
            .success()
    }

    #[test]
    fn runs_the_command_only_while_it_is_wanted() {
        let mut assertion = sleeping();
        assert!(!assertion.hold(false));
        assert!(assertion.hold(true));
        let first = running_pid(&mut assertion).expect("started");
        assert!(assertion.hold(true));
        assert_eq!(running_pid(&mut assertion), Some(first));
        assert!(!assertion.hold(false));
        assert!(!is_alive(first));
    }

    #[test]
    fn starts_the_command_again_when_it_ended_by_itself() {
        let mut assertion = sleeping();
        assertion.hold(true);
        let first = running_pid(&mut assertion).expect("started");
        let (child, _) = assertion.running.as_mut().expect("child");
        child.kill().expect("kill");
        child.wait().expect("wait");
        assert!(assertion.hold(true));
        assert_ne!(running_pid(&mut assertion), Some(first));
    }

    #[test]
    fn ends_what_the_command_started_with_it() {
        let mut assertion = Assertion::new(
            ["sh", "-c", "sleep 30 & echo $! > \"$0\"; wait"]
                .iter()
                .map(|part| (*part).to_owned())
                .collect(),
        );
        let dir = tempfile::tempdir().expect("dir");
        let pid_file = dir.path().join("pid");
        assertion.command.push(pid_file.to_string_lossy().into_owned());
        assertion.hold(true);
        let started = std::time::Instant::now();
        while std::fs::read_to_string(&pid_file).map_or(true, |pid| pid.trim().is_empty()) {
            assert!(started.elapsed().as_secs() < 5, "the child never started");
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        let grandchild: u32 = std::fs::read_to_string(&pid_file)
            .expect("pid")
            .trim()
            .parse()
            .expect("number");
        drop(assertion);
        let started = std::time::Instant::now();
        while is_alive(grandchild) {
            assert!(
                started.elapsed().as_secs() < 5,
                "sleep {grandchild} outlived the assertion"
            );
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
    }

    #[test]
    fn stops_asking_for_a_command_that_is_not_installed() {
        let mut assertion = Assertion::new(vec!["atlas-no-such-caffeinate".to_owned()]);
        assert!(!assertion.hold(true));
        assert!(assertion.is_missing);
        assert!(!assertion.hold(true));
    }

    #[test]
    fn ties_the_command_to_the_daemon_where_there_is_one() {
        let command = assertion_command().expect("a command on macOS and Linux");
        assert_eq!(command[0], "caffeinate");
        assert!(
            command
                .iter()
                .any(|part| part.contains(&std::process::id().to_string()))
        );
    }
}
