// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Updates of the application, from the source the release job built in, or none.
//!
//! Neither the address of the updates nor the key that signs them is in the sources: the release
//! job of the repository merges them into the configuration (`TAURI_CONFIG`). A fork, or a build
//! from the sources, looks for no update rather than for those of another repository.

use std::sync::{Mutex, PoisonError};

use atlas_i18n::tr;
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

/// Name of the plugin, and of its section in the configuration.
const PLUGIN: &str = "updater";

/// Whether the release job gave this build a source of updates.
pub fn is_configured(config: &tauri::Config) -> bool {
    config.plugins.0.contains_key(PLUGIN)
}

/// Whether this build looks for updates, and the update found by the last check.
pub struct PendingUpdate {
    is_enabled: bool,
    update: Mutex<Option<Update>>,
}

impl PendingUpdate {
    pub fn new(is_enabled: bool) -> Self {
        Self {
            is_enabled,
            update: Mutex::new(None),
        }
    }

    fn replace(&self, update: Option<Update>) {
        *self.update.lock().unwrap_or_else(PoisonError::into_inner) = update;
    }

    fn current(&self) -> Option<Update> {
        self.update.lock().unwrap_or_else(PoisonError::into_inner).clone()
    }
}

/// What a check found, for the page.
#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum UpdateCheck {
    /// This build was given no source.
    Disabled,
    UpToDate,
    /// What changed is told on the page of the release, not in the application.
    Available {
        version: String,
        release_page: Option<String>,
    },
}

/// The page of the release, which the release job writes into the manifest next to the version.
fn release_page(manifest: &serde_json::Value) -> Option<String> {
    let page = Url::parse(manifest.get("releasePage")?.as_str()?).ok()?;
    (page.scheme() == "https").then(|| page.into())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    downloaded: u64,
    /// None when the server does not tell the size.
    total: Option<u64>,
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<UpdateCheck, String> {
    let pending = app.state::<PendingUpdate>();
    // Without a source the plugin is not registered, and asking it for its updater would panic.
    if !pending.is_enabled {
        return Ok(UpdateCheck::Disabled);
    }
    let found = app
        .updater()
        .map_err(check_failed)?
        .check()
        .await
        .map_err(check_failed)?;
    let check = match &found {
        None => UpdateCheck::UpToDate,
        Some(update) => UpdateCheck::Available {
            version: update.version.clone(),
            release_page: release_page(&update.raw_json),
        },
    };
    pending.replace(found);
    Ok(check)
}

fn check_failed(error: tauri_plugin_updater::Error) -> String {
    tr!(
        "La recherche de mise à jour a échoué : {error}",
        "The update check failed: {error}"
    )
}

/// Downloads the update found by the last check, installs it and restarts on the new version.
#[tauri::command]
pub async fn install_update(app: AppHandle, on_progress: Channel<DownloadProgress>) -> Result<(), String> {
    let update = app
        .state::<PendingUpdate>()
        .current()
        .ok_or_else(|| tr!("Aucune mise à jour en attente.", "No update is waiting."))?;
    let mut downloaded = 0_u64;
    let bytes = update
        .download(
            |chunk, total| {
                downloaded += chunk as u64;
                let _ = on_progress.send(DownloadProgress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(|error| {
            tr!(
                "Le téléchargement de la mise à jour a échoué : {error}",
                "The download of the update failed: {error}"
            )
        })?;
    // The installer replaces the daemon with the rest of the application, and Windows does not let
    // a running program be replaced. Its agents would lose their sessions at the restart anyway:
    // the new shell replaces a daemon of another version.
    tauri::async_runtime::spawn_blocking(crate::stop_daemon)
        .await
        .map_err(|error| error.to_string())??;
    if let Err(error) = update.install(bytes) {
        // The application stays on its version: its daemon comes back, and its agents can be resumed.
        let handle = app.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || crate::connect(&handle)).await;
        return Err(tr!(
            "L'installation de la mise à jour a échoué : {error}",
            "The installation of the update failed: {error}"
        ));
    }
    // On Windows the installer has already closed the application; elsewhere it starts again here.
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn looks_for_updates_only_when_the_release_job_configured_them() {
        let mut config = tauri::Config::default();
        assert!(!is_configured(&config));
        config.plugins.0.insert(
            PLUGIN.into(),
            serde_json::json!({ "endpoints": ["https://example.com/latest.json"], "pubkey": "key" }),
        );
        assert!(is_configured(&config));
    }

    #[test]
    fn reads_the_release_page_from_the_manifest() {
        let page = "https://github.com/owner/atlas/releases/tag/v1.2.0";
        assert_eq!(
            release_page(&serde_json::json!({ "version": "1.2.0", "releasePage": page })).as_deref(),
            Some(page)
        );
        assert_eq!(release_page(&serde_json::json!({ "version": "1.2.0" })), None);
        assert_eq!(
            release_page(&serde_json::json!({ "releasePage": "javascript:alert(1)" })),
            None
        );
    }

    #[test]
    fn tells_the_page_what_a_check_found() {
        let available = UpdateCheck::Available {
            version: "1.2.0".into(),
            release_page: None,
        };
        assert_eq!(
            serde_json::to_value(available).expect("json"),
            serde_json::json!({ "state": "available", "version": "1.2.0", "releasePage": null })
        );
        assert_eq!(
            serde_json::to_value(UpdateCheck::UpToDate).expect("json"),
            serde_json::json!({ "state": "upToDate" })
        );
    }
}
