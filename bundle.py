import sys
import os

# Bundled data (extracted to a temp dir)

TMP_BUNDLED_DIR = sys._MEIPASS if getattr(sys, 'frozen', None) else "."

ASSETS_DIR = os.path.join(TMP_BUNDLED_DIR, "assets")
STUB_DIR = os.path.join(TMP_BUNDLED_DIR, "stub")
TEMPLATES_DIR = os.path.join(TMP_BUNDLED_DIR, "templates")
VILLAGES_DIR = os.path.join(TMP_BUNDLED_DIR, "villages")
QUESTS_DIR = os.path.join(VILLAGES_DIR, "quests")
CONFIG_DIR = os.path.join(TMP_BUNDLED_DIR, "config")
CONFIG_PATCH_DIR = os.path.join(CONFIG_DIR, "patch")

# Not bundled data (next to server EXE)

BASE_DIR = "."

MODS_DIR = os.path.join(BASE_DIR, "mods")
SAVES_DIR = os.path.join(BASE_DIR, "saves")
SANDBOX_DIR = os.path.join(BASE_DIR, "sandbox")
ENEMIES_DIR = os.path.join(BASE_DIR, "enemy")
FRIENDS_DIR = os.path.join(BASE_DIR, "friend")
CACHE_DIR = os.path.join(BASE_DIR, "cache")
# absolute, because Flask resolves relative folders from the app folder instead of the working directory
DOWNLOADS_DIR = os.path.abspath(os.path.join(BASE_DIR, "download_assets", "assets"))
LOGS_DIR = os.path.join(BASE_DIR, "logs")