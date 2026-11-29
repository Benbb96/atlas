// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Child processes given up with everything they started, not only the first one.

use std::process::Stdio;

use tokio::process::Command;

/// Starts the command at the head of a process group of its own on Unix, so the group can be
/// ended as one. Windows finds the tree from the process id instead.
pub(crate) fn in_own_group(command: &mut Command) -> &mut Command {
    #[cfg(unix)]
    command.process_group(0);
    command
}

/// Ends the process `pid` and all it started when dropped, unless disarmed first. A shell or a
/// `.cmd` shim killed alone leaves its children running: a stuck `pnpm install` or a `node` still
/// calling the tools of Atlas.
pub(crate) struct TreeKiller(Option<u32>);

impl TreeKiller {
    pub(crate) fn new(pid: Option<u32>) -> Self {
        Self(pid)
    }

    /// The process ended on its own: its id may soon belong to another one.
    pub(crate) fn disarm(&mut self) {
        self.0 = None;
    }
}

impl Drop for TreeKiller {
    fn drop(&mut self) {
        if let Some(pid) = self.0 {
            kill_tree(pid);
        }
    }
}

fn kill_tree(pid: u32) {
    let mut command = if cfg!(windows) {
        let mut command = std::process::Command::new("taskkill");
        command.args(["/T", "/F", "/PID", &pid.to_string()]);
        command
    } else {
        let mut command = std::process::Command::new("kill");
        command.args(["-s", "KILL", "--", &format!("-{pid}")]);
        command
    };
    let _ = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}
