"""A keyring for tests: a JSON file named by FAKE_KEYRING_FILE, so no test reads or writes the user's real keyring.
Chosen with PYTHON_KEYRING_BACKEND=fake_keyring.Keyring and this folder on PYTHONPATH."""
import json
import os
from pathlib import Path

from keyring.backend import KeyringBackend
from keyring.errors import PasswordDeleteError


class Keyring(KeyringBackend):
    priority = 1

    def _file(self):
        return Path(os.environ["FAKE_KEYRING_FILE"])

    def _all(self):
        try:
            return json.loads(self._file().read_text())
        except (OSError, ValueError):
            return {}

    def _save(self, data):
        self._file().write_text(json.dumps(data))
        self._file().chmod(0o600)

    def get_password(self, service, username):
        return self._all().get(f"{service}|{username}")

    def set_password(self, service, username, password):
        data = self._all()
        data[f"{service}|{username}"] = password
        self._save(data)

    def delete_password(self, service, username):
        data = self._all()
        if data.pop(f"{service}|{username}", None) is None:
            raise PasswordDeleteError(username)
        self._save(data)
