// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

//! The forges Atlas reads merge requests from, GitHub and GitLab, through the `gh` and `glab`
//! tools already set up on the machine: Atlas keeps no token of its own.

use std::future::Future;
use std::pin::Pin;
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

use crate::contract::{Forge, MergeRequestState, PipelineState};
use crate::language::tr;
use crate::process_tree::in_own_group;

/// A forge tool that has not answered by then waits for something it will never get, such as a login.
const CLI_TIMEOUT: Duration = Duration::from_secs(60);
/// Longest text of a thread kept for the brief: the agent reads the whole thread on the forge.
const THREAD_EXCERPT_CHARS: usize = 600;
/// Threads and jobs read per merge request: a merge request with more is read in part.
const PAGE_SIZE: u32 = 100;

/// Where a merge request lives, as its link says it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MergeRequestRef {
    pub forge: Forge,
    /// Host of the forge, a self-hosted one included.
    pub host: String,
    /// Path of the project on the forge: `owner/repo` on GitHub, `group/subgroup/project` on GitLab.
    pub project: String,
    pub number: u64,
}

/// The merge request a link points to, none when it is not a merge request of a forge Atlas knows.
/// A fragment or a query after the number (a link to one comment) still names the merge request.
pub fn parse_merge_request_url(url: &str) -> Option<MergeRequestRef> {
    let rest = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://"))?;
    let rest = rest.split(['#', '?']).next()?;
    let (host, path) = rest.split_once('/')?;
    let segments: Vec<&str> = path.split('/').filter(|segment| !segment.is_empty()).collect();
    let number_at = |index: usize| segments.get(index)?.parse::<u64>().ok().filter(|number| *number > 0);
    // GitLab marks the end of the project path with `-`, which no project name can be.
    if let Some(dash) = segments.iter().position(|segment| *segment == "-") {
        if segments.get(dash + 1) == Some(&"merge_requests") && dash > 1 {
            return Some(MergeRequestRef {
                forge: Forge::Gitlab,
                host: host.to_owned(),
                project: segments[..dash].join("/"),
                number: number_at(dash + 2)?,
            });
        }
        return None;
    }
    if segments.len() >= 4 && segments[2] == "pull" {
        return Some(MergeRequestRef {
            forge: Forge::Github,
            host: host.to_owned(),
            project: format!("{}/{}", segments[0], segments[1]),
            number: number_at(3)?,
        });
    }
    None
}

/// Every merge request link of a free text, in order and once each, such as the links a ship step hands over.
pub fn merge_request_urls(text: &str) -> Vec<String> {
    let mut urls: Vec<String> = Vec::new();
    for word in text
        .split(|character: char| character.is_whitespace() || matches!(character, ',' | ';' | '<' | '>' | '(' | ')'))
    {
        let word = word.trim_matches(|character: char| matches!(character, '.' | '"' | '\'' | '`' | '[' | ']' | '*'));
        if parse_merge_request_url(word).is_some() && !urls.iter().any(|known| known == word) {
            urls.push(word.to_owned());
        }
    }
    urls
}

/// An open thread of a merge request, with what the brief and the bookkeeping of answers need.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgeThread {
    /// Id the forge answers the thread by.
    pub id: String,
    pub url: String,
    pub author: String,
    /// The first comment, cut short.
    pub excerpt: String,
    pub path: Option<String>,
    pub line: Option<u64>,
    /// Id of the last comment: a thread whose last comment is the agent's answer waits for nobody.
    pub last_note_id: String,
    pub last_note_at: String,
}

/// A job of the pipeline that failed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FailedJob {
    pub name: String,
    pub url: Option<String>,
}

/// A merge request as its forge shows it now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ForgeReading {
    pub title: String,
    pub state: MergeRequestState,
    /// Last commit of the source branch.
    pub head_sha: String,
    pub pipeline: PipelineState,
    pub failed_jobs: Vec<FailedJob>,
    /// The threads still open; resolved ones are left out.
    pub threads: Vec<ForgeThread>,
}

pub type ForgeFuture<T> = Pin<Box<dyn Future<Output = Result<T, String>> + Send>>;

/// What Atlas asks a forge. The real one runs `gh` or `glab`; the tests hand a fake.
pub trait ForgeClient: Send + Sync {
    fn read(&self, merge_request: MergeRequestRef) -> ForgeFuture<ForgeReading>;
    /// Posts `body` as an answer in the thread; returns the id of the new comment.
    fn reply(&self, merge_request: MergeRequestRef, thread_id: String, body: String) -> ForgeFuture<String>;
}

/// The forge tools of the machine, run with the environment the agents get.
pub struct CliForge {
    pub environment: Vec<(String, String)>,
}

impl ForgeClient for CliForge {
    fn read(&self, merge_request: MergeRequestRef) -> ForgeFuture<ForgeReading> {
        let environment = self.environment.clone();
        Box::pin(async move {
            match merge_request.forge {
                Forge::Github => read_github(&environment, &merge_request).await,
                Forge::Gitlab => read_gitlab(&environment, &merge_request).await,
            }
        })
    }

    fn reply(&self, merge_request: MergeRequestRef, thread_id: String, body: String) -> ForgeFuture<String> {
        let environment = self.environment.clone();
        Box::pin(async move {
            match merge_request.forge {
                Forge::Github => {
                    let request = json!({
                        "query": GITHUB_REPLY,
                        "variables": { "thread": thread_id, "body": body },
                    });
                    let answer = run_github(&environment, &merge_request, &request).await?;
                    text_at(&answer, "/data/addPullRequestReviewThreadReply/comment/id")
                        .ok_or_else(|| unexpected_answer("gh"))
                }
                Forge::Gitlab => {
                    let path = format!(
                        "{}/merge_requests/{}/discussions/{thread_id}/notes",
                        gitlab_project(&merge_request),
                        merge_request.number
                    );
                    let request = json!({ "body": body });
                    let answer = run_cli(
                        &environment,
                        "glab",
                        &[
                            "api",
                            "--hostname",
                            &merge_request.host,
                            "-X",
                            "POST",
                            &path,
                            "--input",
                            "-",
                            "-H",
                            "Content-Type: application/json",
                        ],
                        Some(request.to_string()),
                    )
                    .await?;
                    id_at(&answer, "/id").ok_or_else(|| unexpected_answer("glab"))
                }
            }
        })
    }
}

fn unexpected_answer(tool: &str) -> String {
    tr!("réponse inattendue de {tool}", "unexpected answer from {tool}")
}

/// Runs a forge tool and returns what it printed, or why it failed in the words of the tool.
async fn run_cli(
    environment: &[(String, String)],
    program: &str,
    args: &[&str],
    stdin: Option<String>,
) -> Result<Value, String> {
    let resolved = foundry_pty::resolve_command(
        program,
        environment.iter().map(|(key, value)| (key.as_str(), value.as_str())),
    );
    let mut command = Command::new(&resolved.file);
    let spawned = in_own_group(&mut command)
        .args(&resolved.prefix)
        .args(args)
        .env_clear()
        .envs(environment.iter().cloned())
        // Never a prompt nobody would see: a tool that needs a login fails instead.
        .env("GH_PROMPT_DISABLED", "1")
        .env("NO_PROMPT", "1")
        .stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn();
    let mut child = spawned.map_err(|error| {
        tr!(
            "{program} introuvable ou impossible à lancer : {error}",
            "{program} not found or could not be started: {error}"
        )
    })?;
    if let (Some(text), Some(mut input)) = (stdin, child.stdin.take()) {
        input
            .write_all(text.as_bytes())
            .await
            .map_err(|error| tr!("{program} : {error}", "{program}: {error}"))?;
    }
    let output = tokio::time::timeout(CLI_TIMEOUT, child.wait_with_output())
        .await
        .map_err(|_| tr!("{program} ne répond pas", "{program} does not answer"))?
        .map_err(|error| tr!("{program} : {error}", "{program}: {error}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let detail = [stderr.trim(), stdout.trim()]
            .into_iter()
            .find(|text| !text.is_empty())
            .unwrap_or_default()
            .lines()
            .next()
            .unwrap_or_default()
            .to_owned();
        return Err(tr!("{program} a échoué : {detail}", "{program} failed: {detail}"));
    }
    serde_json::from_slice(&output.stdout).map_err(|_| unexpected_answer(program))
}

const GITHUB_READ: &str = "query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      title state isDraft headRefOid
      commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
        __typename
        ... on CheckRun { name status conclusion detailsUrl }
        ... on StatusContext { context state targetUrl }
      } } } } } }
      reviewThreads(first: 100) { nodes {
        id isResolved path line
        first: comments(first: 1) { nodes { body url author { login } } }
        last: comments(last: 1) { nodes { id createdAt } }
      } }
    }
  }
}";

const GITHUB_REPLY: &str = "mutation($thread: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { comment { id } }
}";

/// A GraphQL request through `gh api`, its body on stdin so no free text goes through a command line.
async fn run_github(
    environment: &[(String, String)],
    merge_request: &MergeRequestRef,
    request: &Value,
) -> Result<Value, String> {
    let answer = run_cli(
        environment,
        "gh",
        &["api", "graphql", "--hostname", &merge_request.host, "--input", "-"],
        Some(request.to_string()),
    )
    .await?;
    if let Some(message) = text_at(&answer, "/errors/0/message") {
        return Err(tr!("gh a échoué : {message}", "gh failed: {message}"));
    }
    Ok(answer)
}

async fn read_github(
    environment: &[(String, String)],
    merge_request: &MergeRequestRef,
) -> Result<ForgeReading, String> {
    let (owner, name) = merge_request.project.split_once('/').unwrap_or_default();
    let request = json!({
        "query": GITHUB_READ,
        "variables": { "owner": owner, "name": name, "number": merge_request.number },
    });
    let answer = run_github(environment, merge_request, &request).await?;
    parse_github(&answer).ok_or_else(|| unexpected_answer("gh"))
}

fn text_at(value: &Value, pointer: &str) -> Option<String> {
    value.pointer(pointer)?.as_str().map(str::to_owned)
}

/// An id GitLab writes as a number and GitHub as a string, read as text.
fn id_at(value: &Value, pointer: &str) -> Option<String> {
    match value.pointer(pointer)? {
        Value::String(text) => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
}

fn excerpt(body: &str) -> String {
    let body = body.trim();
    match body.char_indices().nth(THREAD_EXCERPT_CHARS) {
        Some((cut, _)) => format!("{}...", &body[..cut]),
        None => body.to_owned(),
    }
}

fn parse_github(answer: &Value) -> Option<ForgeReading> {
    let pull = answer.pointer("/data/repository/pullRequest")?;
    let state = match (pull["state"].as_str()?, pull["isDraft"].as_bool().unwrap_or(false)) {
        ("MERGED", _) => MergeRequestState::Merged,
        ("CLOSED", _) => MergeRequestState::Closed,
        (_, true) => MergeRequestState::Draft,
        _ => MergeRequestState::Open,
    };
    let checks = pull
        .pointer("/commits/nodes/0/commit/statusCheckRollup/contexts/nodes")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut is_running = false;
    let mut is_canceled = false;
    let mut failed_jobs = Vec::new();
    for check in &checks {
        let (name, outcome, url) = if check["__typename"] == "StatusContext" {
            let state = check["state"].as_str().unwrap_or_default();
            let outcome = match state {
                "PENDING" | "EXPECTED" => "RUNNING",
                "FAILURE" | "ERROR" => "FAILURE",
                _ => "SUCCESS",
            };
            (check["context"].as_str(), outcome, check["targetUrl"].as_str())
        } else {
            let outcome = if check["status"].as_str() != Some("COMPLETED") {
                "RUNNING"
            } else {
                match check["conclusion"].as_str().unwrap_or_default() {
                    "FAILURE" | "TIMED_OUT" | "STARTUP_FAILURE" | "ACTION_REQUIRED" => "FAILURE",
                    "CANCELLED" => "CANCELLED",
                    _ => "SUCCESS",
                }
            };
            (check["name"].as_str(), outcome, check["detailsUrl"].as_str())
        };
        match outcome {
            "RUNNING" => is_running = true,
            "CANCELLED" => is_canceled = true,
            "FAILURE" => failed_jobs.push(FailedJob {
                name: name.unwrap_or_default().to_owned(),
                url: url.map(str::to_owned),
            }),
            _ => {}
        }
    }
    let pipeline = if checks.is_empty() {
        PipelineState::None
    } else if is_running {
        PipelineState::Running
    } else if !failed_jobs.is_empty() {
        PipelineState::Failed
    } else if is_canceled {
        PipelineState::Canceled
    } else {
        PipelineState::Success
    };
    let threads = pull
        .pointer("/reviewThreads/nodes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|thread| thread["isResolved"].as_bool() == Some(false))
        .filter_map(|thread| {
            let first = thread.pointer("/first/nodes/0")?;
            Some(ForgeThread {
                id: thread["id"].as_str()?.to_owned(),
                url: first["url"].as_str().unwrap_or_default().to_owned(),
                author: text_at(first, "/author/login").unwrap_or_default(),
                excerpt: excerpt(first["body"].as_str().unwrap_or_default()),
                path: thread["path"].as_str().map(str::to_owned),
                line: thread["line"].as_u64(),
                last_note_id: text_at(thread, "/last/nodes/0/id")?,
                last_note_at: text_at(thread, "/last/nodes/0/createdAt").unwrap_or_default(),
            })
        })
        .collect();
    Some(ForgeReading {
        title: pull["title"].as_str()?.to_owned(),
        state,
        head_sha: pull["headRefOid"].as_str().unwrap_or_default().to_owned(),
        pipeline,
        // A job that failed while others still run is reported with the rest, once all are done.
        failed_jobs: if pipeline == PipelineState::Failed {
            failed_jobs
        } else {
            Vec::new()
        },
        threads,
    })
}

/// The project as GitLab's API names it: its path, encoded.
fn gitlab_project(merge_request: &MergeRequestRef) -> String {
    format!("projects/{}", merge_request.project.replace('/', "%2F"))
}

async fn read_gitlab(
    environment: &[(String, String)],
    merge_request: &MergeRequestRef,
) -> Result<ForgeReading, String> {
    let host = merge_request.host.as_str();
    let base = format!(
        "{}/merge_requests/{}",
        gitlab_project(merge_request),
        merge_request.number
    );
    let get =
        |path: String| async move { run_cli(environment, "glab", &["api", "--hostname", host, &path], None).await };
    let details = get(base.clone()).await?;
    let discussions = get(format!("{base}/discussions?per_page={PAGE_SIZE}")).await?;
    let pipeline_id = details.pointer("/head_pipeline/id").and_then(Value::as_u64);
    let is_failed = details.pointer("/head_pipeline/status").and_then(Value::as_str) == Some("failed");
    let jobs = match pipeline_id.filter(|_| is_failed) {
        Some(id) => Some(
            get(format!(
                "{}/pipelines/{id}/jobs?scope[]=failed&per_page={PAGE_SIZE}",
                gitlab_project(merge_request)
            ))
            .await?,
        ),
        None => None,
    };
    parse_gitlab(&details, &discussions, jobs.as_ref()).ok_or_else(|| unexpected_answer("glab"))
}

fn parse_gitlab(details: &Value, discussions: &Value, jobs: Option<&Value>) -> Option<ForgeReading> {
    let state = match (details["state"].as_str()?, details["draft"].as_bool().unwrap_or(false)) {
        ("merged", _) => MergeRequestState::Merged,
        ("closed" | "locked", _) => MergeRequestState::Closed,
        (_, true) => MergeRequestState::Draft,
        _ => MergeRequestState::Open,
    };
    let head_sha = details["sha"].as_str().unwrap_or_default().to_owned();
    let head_pipeline = details.get("head_pipeline").filter(|pipeline| !pipeline.is_null());
    // A pipeline of an earlier commit says nothing of the last one, which may get none.
    let pipeline = match head_pipeline.filter(|pipeline| pipeline["sha"].as_str() == Some(head_sha.as_str())) {
        None => PipelineState::None,
        Some(pipeline) => match pipeline["status"].as_str().unwrap_or_default() {
            "success" | "manual" | "skipped" => PipelineState::Success,
            "failed" => PipelineState::Failed,
            "canceled" | "canceling" => PipelineState::Canceled,
            _ => PipelineState::Running,
        },
    };
    let failed_jobs = match (pipeline, jobs.and_then(Value::as_array)) {
        (PipelineState::Failed, Some(jobs)) => jobs
            .iter()
            .filter(|job| job["allow_failure"].as_bool() != Some(true))
            .map(|job| FailedJob {
                name: job["name"].as_str().unwrap_or_default().to_owned(),
                url: job["web_url"].as_str().map(str::to_owned),
            })
            .collect(),
        _ => Vec::new(),
    };
    let url = details["web_url"].as_str().unwrap_or_default();
    let threads = discussions
        .as_array()?
        .iter()
        .filter_map(|discussion| {
            let notes = discussion["notes"].as_array()?;
            let resolvable: Vec<&Value> = notes
                .iter()
                .filter(|note| note["resolvable"].as_bool() == Some(true))
                .collect();
            if resolvable.is_empty() || resolvable.iter().all(|note| note["resolved"].as_bool() == Some(true)) {
                return None;
            }
            let (first, last) = (notes.first()?, notes.last()?);
            Some(ForgeThread {
                id: discussion["id"].as_str()?.to_owned(),
                url: format!("{url}#note_{}", id_at(first, "/id")?),
                author: text_at(first, "/author/username").unwrap_or_default(),
                excerpt: excerpt(first["body"].as_str().unwrap_or_default()),
                path: text_at(first, "/position/new_path"),
                line: first.pointer("/position/new_line").and_then(Value::as_u64),
                last_note_id: id_at(last, "/id")?,
                last_note_at: text_at(last, "/created_at").unwrap_or_default(),
            })
        })
        .collect();
    Some(ForgeReading {
        title: details["title"].as_str()?.to_owned(),
        state,
        head_sha,
        pipeline,
        failed_jobs,
        threads,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_a_pull_request_and_a_merge_request() {
        assert_eq!(
            parse_merge_request_url("https://github.com/cairn/atlas/pull/42/files"),
            Some(MergeRequestRef {
                forge: Forge::Github,
                host: "github.com".to_owned(),
                project: "cairn/atlas".to_owned(),
                number: 42,
            })
        );
        assert_eq!(
            parse_merge_request_url("https://git.example.org/team/sub/shop/-/merge_requests/7#note_12"),
            Some(MergeRequestRef {
                forge: Forge::Gitlab,
                host: "git.example.org".to_owned(),
                project: "team/sub/shop".to_owned(),
                number: 7,
            })
        );
    }

    #[test]
    fn refuses_what_is_not_a_merge_request() {
        for url in [
            "https://github.com/cairn/atlas",
            "https://github.com/cairn/atlas/issues/3",
            "https://github.com/cairn/atlas/pull/abc",
            "https://gitlab.com/team/shop/-/issues/3",
            "https://gitlab.com/-/merge_requests/3",
            "https://bitbucket.org/team/shop/pull-requests/3",
            "ftp://github.com/cairn/atlas/pull/1",
        ] {
            assert_eq!(parse_merge_request_url(url), None, "{url}");
        }
    }

    #[test]
    fn finds_each_link_of_a_free_text_once() {
        let text = "Main: https://gitlab.com/team/shop/-/merge_requests/7.\n- [api](https://github.com/cairn/api/pull/3), https://gitlab.com/team/shop/-/merge_requests/7 and none";
        assert_eq!(
            merge_request_urls(text),
            [
                "https://gitlab.com/team/shop/-/merge_requests/7",
                "https://github.com/cairn/api/pull/3",
            ]
        );
    }

    #[test]
    fn reads_a_pull_request_its_checks_and_its_open_threads() {
        let answer = json!({ "data": { "repository": { "pullRequest": {
            "title": "feat: relances", "state": "OPEN", "isDraft": false, "headRefOid": "abc",
            "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "contexts": { "nodes": [
                { "__typename": "CheckRun", "name": "build", "status": "COMPLETED", "conclusion": "SUCCESS", "detailsUrl": "https://ci/1" },
                { "__typename": "CheckRun", "name": "lint", "status": "COMPLETED", "conclusion": "FAILURE", "detailsUrl": "https://ci/2" },
                { "__typename": "StatusContext", "context": "CodeRabbit", "state": "SUCCESS", "targetUrl": null }
            ] } } } }] },
            "reviewThreads": { "nodes": [
                { "id": "T1", "isResolved": false, "path": "src/a.rs", "line": 3,
                  "first": { "nodes": [{ "body": "  Rename this.  ", "url": "https://github.com/c/s/pull/1#r1", "author": { "login": "coderabbitai" } }] },
                  "last": { "nodes": [{ "id": "C2", "createdAt": "2026-01-01T10:00:00Z" }] } },
                { "id": "T2", "isResolved": true, "path": null, "line": null,
                  "first": { "nodes": [{ "body": "ok", "url": "u", "author": { "login": "x" } }] },
                  "last": { "nodes": [{ "id": "C3", "createdAt": "2026-01-01T10:00:00Z" }] } }
            ] }
        } } } });
        let reading = parse_github(&answer).expect("reading");
        assert_eq!(reading.state, MergeRequestState::Open);
        assert_eq!(reading.pipeline, PipelineState::Failed);
        assert_eq!(
            reading.failed_jobs,
            [FailedJob {
                name: "lint".to_owned(),
                url: Some("https://ci/2".to_owned())
            }]
        );
        assert_eq!(
            reading.threads,
            [ForgeThread {
                id: "T1".to_owned(),
                url: "https://github.com/c/s/pull/1#r1".to_owned(),
                author: "coderabbitai".to_owned(),
                excerpt: "Rename this.".to_owned(),
                path: Some("src/a.rs".to_owned()),
                line: Some(3),
                last_note_id: "C2".to_owned(),
                last_note_at: "2026-01-01T10:00:00Z".to_owned(),
            }]
        );
    }

    #[test]
    fn waits_for_every_check_before_calling_a_pull_request_failed() {
        let answer = |checks: Value| {
            json!({ "data": { "repository": { "pullRequest": {
                "title": "t", "state": "OPEN", "isDraft": true, "headRefOid": "abc",
                "commits": { "nodes": [{ "commit": { "statusCheckRollup": checks } }] },
                "reviewThreads": { "nodes": [] }
            } } } })
        };
        let running = answer(json!({ "contexts": { "nodes": [
            { "__typename": "CheckRun", "name": "lint", "status": "COMPLETED", "conclusion": "FAILURE" },
            { "__typename": "CheckRun", "name": "build", "status": "IN_PROGRESS", "conclusion": null }
        ] } }));
        let reading = parse_github(&running).expect("running");
        assert_eq!(
            (reading.state, reading.pipeline),
            (MergeRequestState::Draft, PipelineState::Running)
        );
        assert!(reading.failed_jobs.is_empty());
        assert_eq!(
            parse_github(&answer(Value::Null)).expect("none").pipeline,
            PipelineState::None
        );
    }

    #[test]
    fn reads_a_merge_request_its_pipeline_and_its_open_discussions() {
        let details = json!({
            "title": "feat: relances", "state": "opened", "draft": false, "sha": "abc",
            "web_url": "https://gitlab.com/team/shop/-/merge_requests/7",
            "head_pipeline": { "id": 9, "status": "failed", "sha": "abc" }
        });
        let discussions = json!([
            { "id": "d1", "notes": [
                { "id": 11, "body": "Typo", "author": { "username": "bob" }, "resolvable": true, "resolved": false,
                  "created_at": "2026-01-01T09:00:00Z", "position": { "new_path": "src/a.rs", "new_line": 4 } },
                { "id": 12, "body": "Fixed", "author": { "username": "atlas" }, "resolvable": true, "resolved": false,
                  "created_at": "2026-01-01T10:00:00Z" }
            ] },
            { "id": "d2", "notes": [{ "id": 13, "body": "done", "resolvable": true, "resolved": true }] },
            { "id": "d3", "notes": [{ "id": 14, "body": "changed the title", "system": true, "resolvable": false }] }
        ]);
        let jobs = json!([
            { "name": "test", "web_url": "https://gitlab.com/j/1", "allow_failure": false },
            { "name": "audit", "web_url": "https://gitlab.com/j/2", "allow_failure": true }
        ]);
        let reading = parse_gitlab(&details, &discussions, Some(&jobs)).expect("reading");
        assert_eq!(reading.pipeline, PipelineState::Failed);
        let jobs: Vec<&str> = reading.failed_jobs.iter().map(|job| job.name.as_str()).collect();
        assert_eq!(jobs, ["test"]);
        assert_eq!(reading.threads.len(), 1);
        let thread = &reading.threads[0];
        assert_eq!(
            (thread.id.as_str(), thread.url.as_str(), thread.last_note_id.as_str()),
            ("d1", "https://gitlab.com/team/shop/-/merge_requests/7#note_11", "12")
        );
        assert_eq!((thread.path.as_deref(), thread.line), (Some("src/a.rs"), Some(4)));
    }

    #[test]
    fn says_nothing_of_the_last_commit_from_the_pipeline_of_an_earlier_one() {
        let details = json!({
            "title": "t", "state": "merged", "sha": "new", "web_url": "u",
            "head_pipeline": { "id": 9, "status": "success", "sha": "old" }
        });
        let reading = parse_gitlab(&details, &json!([]), None).expect("reading");
        assert_eq!(
            (reading.state, reading.pipeline),
            (MergeRequestState::Merged, PipelineState::None)
        );
    }

    #[test]
    fn cuts_a_long_comment_short() {
        let long = "é".repeat(THREAD_EXCERPT_CHARS + 5);
        assert_eq!(excerpt(&long).chars().count(), THREAD_EXCERPT_CHARS + 3);
    }
}
