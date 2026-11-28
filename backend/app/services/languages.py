"""Languages: the app's interface languages and the languages a school can teach.

Two different things, kept apart on purpose:
- **UI language**: buttons, menus and messages. Translated once by the platform
  (webapp/src/i18n/<code>.json). A school picks which ones its students may use.
- **Target language**: what the school teaches. It sets the pronunciation voice,
  the script/font and the text direction of the learning content.
"""

from __future__ import annotations

from typing import Any

# Interface translations that exist in the Mini App.
UI_LANGUAGES: dict[str, str] = {
    "uz": "O‘zbekcha",
    "en": "English",
    "ru": "Русский",
    "ko": "한국어",
    "tr": "Türkçe",
}

# Languages a school can teach: name, text-to-speech voice, script, direction.
TARGET_LANGUAGES: dict[str, dict[str, Any]] = {
    "en": {"name": "English", "tts": "en-US", "script": "latin", "rtl": False},
    "ko": {"name": "한국어 (Korean)", "tts": "ko-KR", "script": "hangul", "rtl": False},
    "tr": {"name": "Türkçe (Turkish)", "tts": "tr-TR", "script": "latin", "rtl": False},
    "ru": {"name": "Русский (Russian)", "tts": "ru-RU", "script": "cyrillic", "rtl": False},
    "de": {"name": "Deutsch (German)", "tts": "de-DE", "script": "latin", "rtl": False},
    "fr": {"name": "Français (French)", "tts": "fr-FR", "script": "latin", "rtl": False},
    "ar": {"name": "العربية (Arabic)", "tts": "ar-SA", "script": "arabic", "rtl": True},
    "zh": {"name": "中文 (Chinese)", "tts": "zh-CN", "script": "han", "rtl": False},
    "ja": {"name": "日本語 (Japanese)", "tts": "ja-JP", "script": "kana", "rtl": False},
    "uz": {"name": "O‘zbekcha (Uzbek)", "tts": "uz-UZ", "script": "latin", "rtl": False},
}


# Free Microsoft Edge neural voices (edge-tts) for each target language.
VOICES: dict[str, str] = {
    "en": "en-US-JennyNeural",
    "ko": "ko-KR-SunHiNeural",
    "tr": "tr-TR-EmelNeural",
    "ru": "ru-RU-SvetlanaNeural",
    "de": "de-DE-KatjaNeural",
    "fr": "fr-FR-DeniseNeural",
    "ar": "ar-SA-ZariyahNeural",
    "zh": "zh-CN-XiaoxiaoNeural",
    "ja": "ja-JP-NanamiNeural",
    "uz": "uz-UZ-MadinaNeural",
}


def voice_for(target_language: str | None) -> str:
    return VOICES.get(target_language or "en", VOICES["en"])


class LanguageError(ValueError):
    pass


def check_school_languages(target: str, ui: list[str], default: str) -> tuple[str, list[str], str]:
    """Validate a school's language settings and return them normalised."""
    target = target.strip().lower()
    if target not in TARGET_LANGUAGES:
        raise LanguageError(f"unsupported target language: {target}")
    ui = list(dict.fromkeys(code.strip().lower() for code in ui))
    if not ui:
        raise LanguageError("choose at least one interface language")
    unknown = [code for code in ui if code not in UI_LANGUAGES]
    if unknown:
        raise LanguageError(f"no interface translation for: {', '.join(unknown)}")
    default = default.strip().lower()
    if default not in ui:
        raise LanguageError("the default language must be one of the interface languages")
    return target, ui, default


def school_languages(ui_languages: list[str] | None) -> list[str]:
    """The school's interface languages, ignoring any that are no longer translated."""
    codes = [c for c in (ui_languages or []) if c in UI_LANGUAGES]
    return codes or ["uz", "en"]


def pick_language(preferred: str | None, ui_languages: list[str], default: str) -> str:
    """The language a student sees: theirs if the school offers it, else the school's default."""
    if preferred and preferred in ui_languages:
        return preferred
    return default if default in ui_languages else ui_languages[0]


def catalog() -> dict[str, Any]:
    return {
        "ui": [{"code": c, "name": n} for c, n in UI_LANGUAGES.items()],
        "target": [{"code": c, **v} for c, v in TARGET_LANGUAGES.items()],
    }


def target_info(code: str) -> dict[str, Any]:
    return {"code": code, **TARGET_LANGUAGES.get(code, TARGET_LANGUAGES["en"])}
