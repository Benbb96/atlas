// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

//! The forges Atlas knows a merge request of: GitHub and GitLab, recognised from the link alone.

use crate::contract::Forge;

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
}
