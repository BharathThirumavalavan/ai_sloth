# Prettier guidelines

How code is formatted, in every task and repository. Two models read each build step's change against these lines.

- Format with the repository's own Prettier settings (its .prettierrc or the prettier key in package.json).
- Never reformat lines the change does not touch.
- A repository with no Prettier settings keeps the formatting its files already use.
