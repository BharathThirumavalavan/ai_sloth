Lint checks code against rules and shows new problems for each repository.

## Choose your rules file

1. Open **Settings** and choose **Lint**.
2. Find the repository and its framework, such as React or Python.
3. In **Yours**, press **Choose…** and pick your rules file.
4. Press **Open** to choose **Your rules file** or **The file ai_sloth runs**.

The rules file you pick is not changed. Built in means ai_sloth's rules. Repository means the repository's own check. Yours means your rules for that framework.

## Add a rule

1. In a React group, press **Add rule**.
2. Pick a JavaScript rule file.
3. Choose **Error** or **Warning**.
4. Press **Add**.

Python uses Ruff's rules and does not accept rules you write.

## Add a plugin

1. In a React group, press **Add plugin**.
2. Type the package name in **Plugin package name**.
3. Press **Add**.

## Turn a rule on or off, or remove it

1. Use the switch beside a rule to turn it on or off.
2. Press **Remove [rule]** to remove a rule you added or a plugin rule.
3. Rules from ESLint, Ruff, or your rules file can be switched off, but not removed here.

## Answer a lint finding you cannot fix

1. Read the **Can't fix a lint finding** card in chat.
2. Choose **Add an ignore line for this rule**, **Fix it another way**, or **Leave it**.
3. Press **Pick one**. If you chose another fix, write it and press **Send**.

An ignore line tells the checker to skip one rule at one line.

- If the rule is the repository's own, the session adds the usual ignore comment on that line.
- If the rule is ai_sloth's built-in rules or your rules, nothing is written in the repository. ai_sloth saves the file, the rule and that line's code in its own list. Later runs skip that finding. If the line's code changes, the finding shows again.

## See or remove ignored lines

1. Open **Settings** and choose **Lint**.
2. Find **Ignored lines** under the repository.
3. Press **Remove** beside a line to check it again on the next run.

## Leave a finding

Not built yet: a finding you leave is saved with your answer, but it doesn't show on the Publish card yet.
