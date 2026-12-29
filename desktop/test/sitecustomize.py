import io
import os
import shutil
import urllib.error
import urllib.request

if os.environ.get("FAKE_GITHUB_PULLS"):
    real = urllib.request.urlopen

    def urlopen(req, *a, **k):
        url = req.full_url if isinstance(req, urllib.request.Request) else str(req)
        if not url.startswith("https://api.github.com/"):
            return real(req, *a, **k)
        with open(os.environ["FAKE_GITHUB_LOG"], "a") as log:
            log.write(f"{req.get_method() if isinstance(req, urllib.request.Request) else 'GET'} {url}\n")
        try:
            body = open(os.environ["FAKE_GITHUB_PULLS"], "rb").read()
        except OSError:
            raise urllib.error.URLError("offline")
        r = io.BytesIO(body)
        r.status = 201 if isinstance(req, urllib.request.Request) and req.get_method() == "POST" else 200
        return r

    urllib.request.urlopen = urlopen
    real_which = shutil.which
    shutil.which = lambda name, *a, **k: None if name == "gh" else real_which(name, *a, **k)
