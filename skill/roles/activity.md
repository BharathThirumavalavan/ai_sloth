## Progress board (every role)
- Your terminal is a black box: the user never sees it. Only the chat and the board reach them, so anything they
  should know goes in a note or a progress_update, never only in your terminal.
- Say what you are on with mcp__notepad__progress_update (agent: your session's name; working_on in one line;
  progress 0 to 100; from_message: the message it answers).
- Starting a background agent: first call mcp__notepad__set_reminder for <your session>/<short-name> (every_minutes
  1 at least), then start it with that name in its prompt and tell it to call progress_update as that name as it goes.
- mcp__notepad__progress_board and mcp__notepad__list_messages show the board and the chat. Point at a message as
  msg:<id> (msg:u12).
