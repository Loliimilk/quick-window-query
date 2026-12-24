import json

from fastapi import HTTPException


def completion_content(model, **options):
    try:
        result = model.create_chat_completion(**options)
    except ValueError as error:
        # llama.cpp checks the formatted chat tokens, including the model's template.
        if "exceed context window" in str(error):
            raise HTTPException(422, "Input exceeds the model context window.") from error
        raise

    choices = result.get("choices") if isinstance(result, dict) else None
    choice = choices[0] if isinstance(choices, list) and choices else None
    if not isinstance(choice, dict):
        raise HTTPException(502, "Missing model response.")
    reason = choice.get("finish_reason")
    if reason == "length":
        raise HTTPException(422, "Translation exceeded the output limit.")
    message = choice.get("message")
    content = message.get("content") if isinstance(message, dict) else None
    if reason != "stop" or not isinstance(content, str) or not content.strip():
        raise HTTPException(502, "Incomplete model response.")
    return content


def parse_translation(content):
    result = json.loads(content)
    translation = result.get("translation") if isinstance(result, dict) else None
    if not isinstance(translation, str) or not translation.strip():
        raise ValueError("Missing translation")
    return translation.strip()
