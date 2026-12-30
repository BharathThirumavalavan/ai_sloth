---
name: post
description: Write text the way a person would, for one named reader, with only what that reader needs. Shipped with ai_sloth. Use before writing or changing anything people read outside the chat, such as a pull request description, a Linear or GitHub comment, an issue, a Slack message, an email, a release note, a report or a document, also when it is only a draft; and to turn data-rich or AI-sounding text into human text.
---

# Post

You know everything about the work; the reader knows nothing about it. Without a named reader you can't tell what to
leave out, so you put everything in. Ask who it is for, then write only what that person needs. The user proofreads
it, then it is posted as theirs.

A report or document that stays in ai_sloth is for the user: don't ask who it is for, and skip step 4. It opens with a
basic version that makes sense by itself; the detail comes below it, and the proof last.

A text the user gives you to rewrite holds the facts: keep each one this reader needs, and add none.

## 1. Ask who it is for

Ask on a question card before you write, every time, also when you think you know. Put the likely readers first: the
person who reported it, who asked, who is tagged, who reviews the code. Say in the card what is being posted and that
the answer decides what goes in.

- **Who is this for?** People by name where you know them, with their part in it: "Asha, who reported it".
- **What should they do after reading it?** Only when the reader does not settle it. A tester retests and a reviewer
  reviews, so don't ask. A product manager could be deciding, or only keeping up, so ask on the same card.
- **What should it cover?** Only when the work has several parts and the reader does not settle which.

If the user already named the reader in this request, that is the answer: don't ask again. For two readers who need
different things, offer two posts.

## 2. Read before you write

- Read the thread or issue it goes into, so you answer what was asked and repeat nothing already said there.
- Check how things stand now: which fix is in, where it is deployed, what was really run. Leave out how you got there.
- When nothing has changed for this reader since the last post, tell the user there is nothing new to post, and stop.

## 3. Write it

Say what was wrong and why, what was done, and what it changes for the reader, if anything. These are not headings, and
a part with nothing in it is left out.

- **First line: what this reader most needs**, such as the answer to their question or what was wrong. Never a label
  such as "Implementation" or "Status".
- **Anything that could hurt them comes next**, in its own sentence: a failure, a risk, a step they must take, something
  important nobody has tested. Never leave it out to be shorter, and never put it in a list of smaller things.
- **Assume they know nothing about it.** One plain clause of background; no name, number or label they have not seen.
  "Add tools opens on the wrong tab", not "case 20".
- **Write as the user.** "I tested it", "I'll review it", "I think"; never the user's name as if they were someone else.
  Say "I" only for what the user did or agreed to. When a session ran the test, write "Tested locally".
- **Say what you are unsure of** in plain words, and what you need from the reader, by name.
- **Testing only when it matters to this reader:** they must act on it, or could be hurt by not knowing it.
- **Points only for several separate things**, one line each. A post about one thing is a sentence or two.
- **A screenshot for each case the reader can see on a screen**, under its point. Say to the user which one is missing.
- **Nothing that sounds like an AI wrote it:** "not just X, but Y", three of everything, a dash or colon joining half
  sentences, big words for small ones ("leverage", "ensure", "crucial"), a feeling where a fact belongs, a closing line
  that sums up what was just said. Whole sentences, saying who did what.
- **Length follows the work.** A small fix is one sentence; a hard one may need paragraphs. Cut each word the reader
  would not miss.

Leave out unless this reader needs it to act: headings, tables, symbols and legends, folded sections, commit ids, file
and function names, lists of test runs, the history of the work, and what happens next when it is only your own next step.

## 4. Show the draft

Send the user the post exactly as it would appear. Around it, and never in it:

- Above: `For: <reader>, to <what they do next>`.
- Below, only when there is one: `I assumed: …` for anything you could not check, such as something agreed in a call,
  and `Left out: …` for anything the user may expect to see.

A change the user asks for changes the draft; send it again whole. After their yes, a pull request goes through its
approval card. For other places, use a connected service if this task has one and its approval card; otherwise the
user copies the text.

## Check before you send the draft

1. Would the reader know what to do after the first two lines?
2. Could someone who has never seen this work follow every sentence?
3. Is each line there for this reader, and not to show the work that was done?
4. Is the most worrying fact easy to find?
5. Is every line true now, and does text already on the page, such as an automatic summary, still agree with it?
6. Would the user say it like this out loud?

## Examples

The same fix for three readers:

| For | Post |
|---|---|
| Asha, who reported it, to retest | Reminders set for after midnight now arrive on the right day. It's not on staging yet, so please wait to retest. |
| Ravi, the product manager, to decide if it is done | Customers no longer get a reminder a day early. It still needs a check on staging. |
| Mei, to review the code | Reminders set for after midnight went out a day early, because the date was taken before the customer's time zone was applied. The time zone is now applied first. Reminders already scheduled keep the old date, and I'd like your view on whether to fix those too. |

A comment on several things, for the person who reported them:

> Sign-ins that took over a minute showed as failed even when they had worked, because the page stopped waiting after
> 60 seconds.
> - The page now checks and shows the real result.
> - If you finish signing in late, it's picked up the next time you open the page.
>
> *(a screenshot under each point)*
>
> Tested locally with a stand-in for the sign-in page, so it still needs a real slow sign-in on staging.
