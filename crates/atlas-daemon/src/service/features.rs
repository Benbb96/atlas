// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Features: the orchestrator groups the agents that deliver one piece of work together.

use crate::contract::FeatureView;
use crate::error::{Result, refuse};
use crate::store::{AgentPatch, AgentRecord};

use super::AgentService;

impl AgentService {
    /// The feature an input names, refused in words the orchestrator can act on when it is unknown.
    pub(super) fn require_feature(&self, feature_id: &str) -> Result<FeatureView> {
        match self.store().get_feature(feature_id)? {
            Some(feature) => Ok(feature),
            None => refuse!("feature inconnue : {feature_id}", "unknown feature: {feature_id}"),
        }
    }

    pub fn create_feature(&self, title: &str, epic_ref: Option<&str>) -> Result<FeatureView> {
        let title = title.trim();
        if title.is_empty() {
            refuse!("title : texte vide", "title: empty text");
        }
        let epic_ref = epic_ref.map(str::trim).filter(|epic_ref| !epic_ref.is_empty());
        self.store().create_feature(title, epic_ref)
    }

    /// Puts an agent of the board in a feature, or takes it out of its own with none.
    pub fn set_feature(&self, agent_id: &str, feature_id: Option<&str>) -> Result<AgentRecord> {
        let agent = self.store().require_agent(agent_id)?;
        if agent.archived_at.is_some() {
            refuse!(
                "{} est archivé : il n'est plus sur le board",
                "{} is archived: it is no longer on the board",
                agent.ticket_ref
            );
        }
        if let Some(feature_id) = feature_id {
            self.require_feature(feature_id)?;
        }
        self.update(
            agent_id,
            AgentPatch {
                feature_id: Some(feature_id.map(str::to_owned)),
                ..AgentPatch::default()
            },
        )
    }
}
