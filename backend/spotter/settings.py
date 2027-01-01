import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
# Only load the local routing credential; production uses the host secret store.
if not os.getenv("VERCEL") and "STADIA_API_KEY" not in os.environ:
    local_env = BASE_DIR / ".env"
    if local_env.is_file():
        for line in local_env.read_text(encoding="utf-8-sig").splitlines():
            name, sep, value = line.partition("=")
            if sep and name.strip() == "STADIA_API_KEY":
                os.environ.setdefault("STADIA_API_KEY", value.strip().strip("\"'"))
                break
DEBUG = os.environ.get("DJANGO_DEBUG", "0") == "1"
SECRET_KEY = os.environ.get(
    "DJANGO_SECRET_KEY", "local-development-only-not-for-production"
)
ALLOWED_HOSTS = os.environ.get("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")
ROOT_URLCONF = "spotter.urls"
INSTALLED_APPS = ["django.contrib.staticfiles"]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.common.CommonMiddleware",
]
STATIC_URL = "/static/"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

WSGI_APPLICATION = "spotter.wsgi.application"
# Vercel supplies the deployment hostname; only the known project aliases are accepted.
if os.getenv("VERCEL"):
    ALLOWED_HOSTS += [
        h
        for h in (os.getenv("VERCEL_URL"), os.getenv("VERCEL_PROJECT_PRODUCTION_URL"))
        if h
    ]
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_CONTENT_TYPE_NOSNIFF = True
    SECURE_REFERRER_POLICY = "no-referrer"
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "weatherline-demo",
        "TIMEOUT": 600,
        "OPTIONS": {"MAX_ENTRIES": 256},
    }
}
