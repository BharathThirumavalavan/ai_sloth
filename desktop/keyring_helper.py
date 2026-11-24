#!/usr/bin/env python3
"""ai_sloth's saved secrets in the desktop keyring (the Secret Service, unlocked by the desktop login).

    keyring_helper.py available              exit 0 when a desktop keyring can be used here
    keyring_helper.py set <account>          the value comes on standard input, never as an argument
    keyring_helper.py get <account>          the value goes to standard output, for its one caller
    keyring_helper.py delete <account>

An account is "<task id>/<NAME>" or "shared/<NAME>"; a secret's 4-character preview is the account "<account>#hint".
Only the window's own process and secrets.sh run this; the guard refuses it to every session (cards.py)."""
import sys

import keyring
from keyring.errors import KeyringError, PasswordDeleteError

SERVICE = "ai_sloth"


def usable():
    """A real store: keyring falls back to one that fails or keeps nothing when no desktop keyring answers."""
    kr = keyring.get_keyring()
    return kr.priority > 0 and type(kr).__module__.split(".")[-1] not in ("fail", "null", "chainer")


def main(argv):
    if argv[:1] == ["available"]:
        return 0 if usable() else 1
    if len(argv) != 2 or argv[0] not in ("set", "get", "delete") or not argv[1].strip():
        print(__doc__, file=sys.stderr)
        return 2
    verb, account = argv
    try:
        if verb == "set":
            value = sys.stdin.read()
            if not value:
                return 1
            keyring.set_password(SERVICE, account, value)
        elif verb == "get":
            value = keyring.get_password(SERVICE, account)
            if value is None:
                return 1
            sys.stdout.write(value)
        else:
            try:
                keyring.delete_password(SERVICE, account)
            except PasswordDeleteError:
                pass  # already gone: deleting is done
    except KeyringError as e:
        print(f"the desktop keyring refused: {type(e).__name__}", file=sys.stderr)  # never the value
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
