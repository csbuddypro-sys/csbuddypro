import os
from dataclasses import dataclass


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


@dataclass(frozen=True)
class TestConfig:
    base_url: str = _env("CSBUDDY_BASE_URL", "http://localhost:5173")
    admin_email: str = _env("CSBUDDY_ADMIN_EMAIL", "admin@csbuddypro.local")
    admin_password: str = _env("CSBUDDY_ADMIN_PASSWORD", "admin123")
    user_email: str = _env("CSBUDDY_USER_EMAIL", "csm@csbuddypro.local")
    user_password: str = _env("CSBUDDY_USER_PASSWORD", "csm123")
    headless: bool = _env("CSBUDDY_HEADLESS", "true").lower() == "true"
    slow_mo_ms: int = int(_env("CSBUDDY_SLOW_MO_MS", "0"))


CONFIG = TestConfig()
