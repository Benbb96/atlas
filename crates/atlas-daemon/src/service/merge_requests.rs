// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Following the merge requests of the agents on their forge: their state, their pipeline and
//! their open threads, read again as long as something may still change.

use std::time::Duration;

use chrono::{DateTime, Utc};

use crate::clock::parse_iso;
use crate::error::Result;
use crate::forge::parse_merge_request_url;
use crate::store::{AgentRecord, MergeRequestRecord};

use super::{AgentService, Event};

/// How often a merge request is read while it is awaited: a pipeline runs, or the agent waits for its feedback.
const AWAITED_INTERVAL: Duration = Duration::from_secs(30);
/// How often an open merge request nobody waits for is read, so the board stays true.
const IDLE_INTERVAL: Duration = Duration::from_secs(5 * 60);

/// Whether a merge request is to be read again now.
fn is_due(merge_request: &MergeRequestRecord, is_awaited: bool, now: DateTime<Utc>) -> bool {
    // Merged or closed and read since: nothing more will happen on it.
    if merge_request.state.is_some_and(|state| state.is_final()) && merge_request.read_error.is_none() {
        return false;
    }
    let Some(checked_at) = merge_request.checked_at.as_deref().and_then(parse_iso) else {
        return true;
    };
    let is_running = merge_request.pipeline == Some(crate::contract::PipelineState::Running);
    let interval = if is_awaited || is_running {
        AWAITED_INTERVAL
    } else {
        IDLE_INTERVAL
    };
    (now - checked_at).to_std().is_ok_and(|elapsed| elapsed >= interval)
}

/// The record without what changes at every reading: two readings that say the same are not news.
fn without_stamp(merge_request: &MergeRequestRecord) -> MergeRequestRecord {
    MergeRequestRecord {
        checked_at: None,
        ..merge_request.clone()
    }
}

impl AgentService {
    /// Reads again the merge requests that are due, and tells the clients of those that changed.
    pub async fn poll_merge_requests(&self) -> Result<()> {
        for agent in self.store().list_agents(false)? {
            self.poll_agent_merge_requests(&agent).await?;
        }
        Ok(())
    }

    async fn poll_agent_merge_requests(&self, agent: &AgentRecord) -> Result<()> {
        let is_awaited = self.is_awaiting_merge_requests(agent);
        let mut is_changed = false;
        for merge_request in &agent.merge_requests {
            let Some(reference) = parse_merge_request_url(&merge_request.url) else {
                continue;
            };
            if !is_due(merge_request, is_awaited, self.now()) {
                continue;
            }
            let reading = self.0.deps.forge.read(reference).await;
            if let Err(error) = &reading {
                tracing::warn!("{}: {error}", merge_request.url);
            }
            self.store().save_reading(&agent.id, &merge_request.url, &reading)?;
            let Some(fresh) = self.store().get_agent(&agent.id)? else {
                return Ok(());
            };
            is_changed |= fresh
                .merge_requests
                .iter()
                .find(|candidate| candidate.url == merge_request.url)
                .is_some_and(|candidate| without_stamp(candidate) != without_stamp(merge_request));
        }
        if is_changed && let Some(fresh) = self.store().get_agent(&agent.id)? {
            // An agent archived during the reading stays off the board.
            if fresh.archived_at.is_none() {
                self.emit(Event::Agent(Box::new(fresh)));
            }
        }
        Ok(())
    }

    /// Whether the agent's workflow waits on its merge requests right now.
    fn is_awaiting_merge_requests(&self, _agent: &AgentRecord) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contract::{MergeRequestState, PipelineState};

    fn record(
        state: Option<MergeRequestState>,
        pipeline: Option<PipelineState>,
        checked_at: Option<&str>,
    ) -> MergeRequestRecord {
        MergeRequestRecord {
            url: "https://github.com/cairn/shop/pull/1".to_owned(),
            state,
            pipeline,
            checked_at: checked_at.map(str::to_owned),
            ..MergeRequestRecord::default()
        }
    }

    #[test]
    fn reads_a_merge_request_again_sooner_while_something_runs() {
        let now = parse_iso("2026-01-01T10:01:00.000Z").expect("now");
        let minute_ago = Some("2026-01-01T10:00:00.000Z");
        let open = Some(MergeRequestState::Open);
        assert!(is_due(&record(None, None, None), false, now));
        assert!(!is_due(
            &record(open, Some(PipelineState::Success), minute_ago),
            false,
            now
        ));
        assert!(is_due(
            &record(open, Some(PipelineState::Success), minute_ago),
            true,
            now
        ));
        assert!(is_due(
            &record(open, Some(PipelineState::Running), minute_ago),
            false,
            now
        ));
        assert!(!is_due(
            &record(Some(MergeRequestState::Merged), None, Some("2025-01-01T00:00:00.000Z")),
            true,
            now
        ));
    }
}
