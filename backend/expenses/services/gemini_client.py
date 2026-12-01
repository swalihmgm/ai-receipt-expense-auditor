import logging
import os
from pathlib import Path
from typing import TypeVar

from dotenv import load_dotenv
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, ValidationError

logger = logging.getLogger(__name__)

BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / '.env')

DEFAULT_MODEL_NAME = os.getenv('GEMINI_MODEL', 'gemini-3.8-flash')
FALLBACK_MODELS = ('gemini-3.5-flash-lite', 'gemini-3.1-flash-lite')
RETRYABLE_STATUS_CODES = {404, 429, 500, 502, 503, 504}

SchemaT = TypeVar('SchemaT', bound=BaseModel)


class GeminiServiceError(Exception):
    """Raised with a user-friendly message when a Gemini call or validation fails."""


def _friendly_api_error_message(exc: Exception) -> str:
    """Translate raw Gemini SDK exceptions into safe, human-readable messages."""
    code = getattr(exc, 'code', None)
    if code == 429:
        return (
            'Daily or rate limit reached on your Gemini API project. '
            'Please wait a moment and retry, or link Cloud Billing in Google AI Studio.'
        )
    if code in (401, 403):
        return 'AI service authentication failed. Please check that your Gemini API key is valid.'
    if code == 400:
        return 'We could not process this receipt or text. Try a clearer photo or edit the text.'
    if code == 404:
        return 'The configured AI model is currently unavailable. Please try again shortly.'
    if code in (500, 502, 503, 504):
        return 'The AI service is temporarily experiencing high demand. Please try again shortly.'
    return 'The AI service could not complete this request right now. Please try again.'


def generate_structured_output(
    *,
    contents: list,
    schema: type[SchemaT],
    temperature: float = 0.1,
    client_cls=genai.Client,
) -> SchemaT:
    """Invoke Gemini structured output with timeout, retry, and model fallback."""
    api_key = os.getenv('GEMINI_API_KEY')
    if not api_key:
        raise GeminiServiceError(
            'Gemini API key is not configured yet. Add GEMINI_API_KEY to backend/.env to enable AI features.'
        )

    config = types.GenerateContentConfig(
        response_mime_type='application/json',
        response_schema=schema,
        temperature=temperature,
    )

    try:
        client = client_cls(
            api_key=api_key,
            http_options=types.HttpOptions(
                timeout=20000,
                retry_options=types.HttpRetryOptions(attempts=2),
            ),
        )

        configured_model = os.getenv('GEMINI_MODEL')
        primary_model = configured_model or DEFAULT_MODEL_NAME
        candidate_models = [primary_model]
        if not configured_model:
            candidate_models.extend(m for m in FALLBACK_MODELS if m != primary_model)

        last_retryable_error = None
        response = None
        for model_name in candidate_models:
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=config,
                )
                break
            except genai_errors.APIError as exc:
                code = getattr(exc, 'code', None)
                if isinstance(exc, genai_errors.ServerError) or code in RETRYABLE_STATUS_CODES:
                    logger.warning('Gemini model %s failed (%s); trying fallback.', model_name, code)
                    last_retryable_error = exc
                    continue
                raise
        else:
            logger.error('All Gemini candidate models failed: %s', last_retryable_error)
            raise GeminiServiceError(
                _friendly_api_error_message(last_retryable_error)
            ) from last_retryable_error

        parsed = getattr(response, 'parsed', None)
        if isinstance(parsed, schema):
            return parsed
        if isinstance(parsed, dict):
            return schema.model_validate(parsed)

        raw_json = getattr(response, 'text', None)
        if not raw_json:
            raise GeminiServiceError(
                'The AI did not return any readable receipt details. Please try again.'
            )
        return schema.model_validate_json(raw_json)
    except GeminiServiceError:
        raise
    except genai_errors.APIError as exc:
        logger.warning('Gemini API error: %s', exc)
        raise GeminiServiceError(_friendly_api_error_message(exc)) from exc
    except ValidationError as exc:
        logger.warning('Gemini structured output validation failed: %s', exc)
        raise GeminiServiceError(
            'We could not match the extracted details cleanly. Please try a clearer image or edit the text.'
        ) from exc
    except Exception as exc:
        logger.exception('Unexpected Gemini service failure')
        raise GeminiServiceError(
            'Unable to reach the AI service right now. Please try again in a moment.'
        ) from exc
