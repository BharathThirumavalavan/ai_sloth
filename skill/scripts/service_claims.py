import http.client
import re
import urllib.error
import urllib.parse
import urllib.request

from text_checks import SPACES, in_order

ANY_CASE = re.IGNORECASE
SERVICE = re.compile(r"\b(server|service|app|site|frontend|backend|api|port|localhost)", ANY_CASE)
IS_UP = re.compile(r"\b(is|are|it.?s|now|stays?) (up|running|live|listening)\b|\b(up|running|listening) (at|on)\b|"
                   r"\bstarted\b", ANY_CASE)
ADDRESS = re.compile(rf"(https?://)?(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):[0-9]+[^\n{SPACES}|)*]*")
ANSWER_SECONDS = 2


class FirstAnswerOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_: object) -> None:
        return None


def answers(address: str) -> bool:
    # Windows cannot connect to 0.0.0.0, which means every address of this computer.
    url = urllib.parse.quote(address.replace("//0.0.0.0:", "//127.0.0.1:"), safe="%/:?#[]@!$&'()*+,;=~")
    try:
        urllib.request.build_opener(FirstAnswerOnly).open(url, timeout=ANSWER_SECONDS).close()
    except urllib.error.HTTPError as answer:
        answer.close()
    except (OSError, ValueError, OverflowError, http.client.HTTPException):
        return False
    return True


def problems(text: str) -> list[str]:
    claims = [line for line in text.split("\n") if SERVICE.search(line) and IS_UP.search(line)]
    if not claims:
        return []
    addresses = in_order(re.sub(r"[.,;:]+$", "", m[0]) for line in claims for m in ADDRESS.finditer(line))
    if not addresses:
        return ["It says a service is up or running but names no address. Give the address (for example "
                "http://localhost:<port>); the gate checks that it answers."]
    urls = [a if a.startswith("http") else f"http://{a}" for a in addresses]
    return [f"It says {url} is up, but {url} does not answer now. Check that it runs first." for url in urls
            if not answers(url)]
