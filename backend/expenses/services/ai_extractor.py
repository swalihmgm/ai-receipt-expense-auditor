from datetime import date
from typing import Literal

from google import genai
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, Field

from .gemini_client import GeminiServiceError, generate_structured_output

MAX_IMAGE_DIMENSION = 1600

CategoryLiteral = Literal[
    'Food',
    'Groceries',
    'Transport',
    'Utilities',
    'Shopping',
    'Subscriptions',
    'Other',
]


class ReceiptExtractionError(Exception):
    """Raised when receipt or SMS extraction fails."""


class ExtractedLineItem(BaseModel):
    name: str
    quantity: int = Field(default=1, ge=1)
    unit_price: float = Field(ge=0.0)


class ReceiptExtractionSchema(BaseModel):
    merchant: str
    date: str = Field(
        default_factory=lambda: date.today().isoformat(),
        description='Transaction date in ISO format YYYY-MM-DD',
    )
    total_amount: float = Field(ge=0.0)
    tax_amount: float = Field(default=0.0, ge=0.0)
    currency: str = Field(default='INR')
    category: CategoryLiteral = 'Other'
    confidence_score: float = Field(ge=0.0, le=1.0)
    items: list[ExtractedLineItem] = Field(default_factory=list)


def _build_extraction_prompt() -> str:
    """Build extraction instructions with the current ISO date for fallback."""
    return (
        'You are an accurate financial receipt and transaction SMS parser. '
        'Extract structured expense fields from the provided input. '
        'Rules:\n'
        '- Return merchant name cleanly (no trailing store codes unless part of brand).\n'
        '- Return date in ISO format YYYY-MM-DD. If the year or full date is missing, '
        f'use {date.today().isoformat()}.\n'
        '- Return total_amount and tax_amount as numeric values (0.0 if tax is not shown).\n'
        '- Return currency as a 3-letter ISO code (e.g., INR, USD, EUR). Default to INR if '
        'indicated by Rs/₹/UPI or unclear.\n'
        '- Classify category strictly into one of: Food, Groceries, Transport, Utilities, '
        'Shopping, Subscriptions, Other.\n'
        '- Provide confidence_score between 0.0 and 1.0 reflecting extraction certainty.\n'
        '- Extract individual line items into items (empty list if none are listed, e.g., SMS alerts).'
    )


def _prepare_image(image_path: str) -> Image.Image:
    """Open, auto-orient, and resize an image so max dimension <= 1600px."""
    try:
        with Image.open(image_path) as img:
            oriented = ImageOps.exif_transpose(img)
            if max(oriented.size) > MAX_IMAGE_DIMENSION:
                oriented.thumbnail(
                    (MAX_IMAGE_DIMENSION, MAX_IMAGE_DIMENSION),
                    Image.Resampling.LANCZOS,
                )
            if oriented.mode not in ('RGB', 'RGBA'):
                oriented = oriented.convert('RGB')
            return oriented.copy()
    except (FileNotFoundError, UnidentifiedImageError, OSError) as exc:
        raise ReceiptExtractionError(
            'We could not read that image file. Please upload a valid JPEG, PNG, or WEBP photo.'
        ) from exc


def _normalize_iso_date(raw_date: str | None) -> str:
    """Validate YYYY-MM-DD date string or fall back to today's ISO date."""
    if raw_date:
        try:
            return date.fromisoformat(raw_date.strip()).isoformat()
        except ValueError:
            pass
    return date.today().isoformat()


def extract_receipt_data(
    image_path: str | None = None,
    raw_text: str | None = None,
) -> dict:
    """Extract structured expense data from a receipt image and/or raw SMS text."""
    cleaned_text = raw_text.strip() if isinstance(raw_text, str) else None
    if not image_path and not cleaned_text:
        raise ReceiptExtractionError('Either image_path or raw_text must be provided.')

    contents: list = [_build_extraction_prompt()]
    if image_path:
        contents.append(_prepare_image(image_path))
    if cleaned_text:
        contents.append(f'Transaction / receipt text:\n{cleaned_text}')

    try:
        validated = generate_structured_output(
            contents=contents,
            schema=ReceiptExtractionSchema,
            temperature=0.1,
            client_cls=genai.Client,
        )
    except GeminiServiceError as exc:
        raise ReceiptExtractionError(str(exc)) from exc

    data = validated.model_dump()
    data['date'] = _normalize_iso_date(data.get('date'))
    data['confidence_score'] = max(0.0, min(1.0, float(data['confidence_score'])))
    return data
