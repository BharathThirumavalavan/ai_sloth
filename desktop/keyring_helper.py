#!/usr/bin/env python3
import contextlib
import sys

import keyring
from keyring.errors import KeyringError, PasswordDeleteError

HELP = """ai_sloth's saved secrets in the desktop keyring (Linux: the Secret Service, unlocked by the desktop login;
macOS: the Keychain; Windows: the Credential Manager).

    keyring_helper.py available              exit 0 when a desktop keyring can be used here
    keyring_helper.py set <account>          the value comes on standard input, never as an argument
    keyring_helper.py get <account>          the value goes to standard output, for its one caller
    keyring_helper.py delete <account>

An account is "<task id>/<NAME>" or "shared/<NAME>"; a secret's 4-character preview is the account "<account>#hint".
Only the window's own process and secret_values.py run this; the guard refuses it to every session (cards.py)."""
SERVICE = "ai_sloth"
NO_KEYRING = ("fail", "null", "chainer")
WINDOWS_BYTES = 2560


def kind_of_keyring() -> str:
    return type(keyring.get_keyring()).__module__.split(".")[-1]


def usable() -> bool:
    return keyring.get_keyring().priority > 0 and kind_of_keyring() not in NO_KEYRING


def save(account: str) -> int:
    value = sys.stdin.buffer.read().decode("utf-8")
    if not value:
        return 1
    if kind_of_keyring() == "Windows" and len(value.encode("utf-16-le")) > WINDOWS_BYTES:
        print(f"Windows keeps at most {WINDOWS_BYTES // 2} characters in one secret; this one is longer.",
              file=sys.stderr)
        return 1
    keyring.set_password(SERVICE, account, value)
    return 0


def show(account: str) -> int:
    value = keyring.get_password(SERVICE, account)
    if value is None:
        return 1
    sys.stdout.buffer.write(value.encode("utf-8"))
    return 0


def delete(account: str) -> int:
    with contextlib.suppress(PasswordDeleteError):
        keyring.delete_password(SERVICE, account)
    return 0


VERBS = {"set": save, "get": show, "delete": delete}


def main(argv: list[str]) -> int:
    if argv[:1] == ["available"]:
        return 0 if usable() else 1
    if len(argv) != 2 or argv[0] not in VERBS or not argv[1].strip():
        print(HELP, file=sys.stderr)
        return 2
    try:
        return VERBS[argv[0]](argv[1])
    except KeyringError as e:
        print(f"the desktop keyring refused: {type(e).__name__}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
