# GitHub PR Deploy Button (Chrome Extension)

Adds a floating **Deploy** button on GitHub pull request pages.
When clicked, it fills the PR comment box with `/deploy` and submits it.

## Install locally

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** (top-right).
3. Click **Load unpacked**.
4. Select this folder.

## Use

1. Open any GitHub PR page (URL pattern like `/owner/repo/pull/123`).
2. Click the floating **Deploy** button at bottom-right.
3. The extension posts `/deploy` using the PR comment form.

## Notes

- Works with GitHub's new (React) pull request page and the classic one.
- The button is only shown on the Conversation tab of `tyro-private` PRs.
- If GitHub changes its comment form markup in the future, update the selectors at the top of `content.js`.