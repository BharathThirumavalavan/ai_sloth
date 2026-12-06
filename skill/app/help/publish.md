Publish saves your finished changes, uploads them and opens a pull request.

## Publish your changes

The Publish card appears in the chat during the Publish step. It has one row for each repository.

1. Find your repository's row in the table.
2. Tick **Commit** to save your changes.
3. Tick **Push** to upload them.
4. Tick **Pull request** to ask your team to review them. This also ticks **Push**, because a pull request needs the upload.
5. If the card shows a list marked "Not done", read it first. Those things are still open.
6. When there is a "Not done" list, type yes in the field 'Type "yes" to publish anyway'.
7. Select **Publish**. The button stays off until you tick at least one box.

## Add your GitHub token

The pull request needs your GitHub token. Without it, no pull request is opened and the chat tells you to save it.

1. Press your profile picture and choose **Secrets**.
2. Save your GitHub token under the name GITHUB_TOKEN.
3. Go back to the Publish card and select **Publish** again.

## When a box can't be ticked

A box that can't be ticked is blocked on purpose.

1. Hover over the grey box.
2. Read the tooltip. For example, "Nothing to commit" means this repository has no new changes.
3. Fix the reason it names, then try again.

## Publish a branch from Source Control

Source Control has a **Publish Branch** action for sending a branch to a remote.

## Not built yet

A lint finding you choose to leave doesn't show on the Publish card yet.
