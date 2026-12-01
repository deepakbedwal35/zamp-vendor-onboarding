# backend/ai-service/app/detectors

Deterministic PDF text extraction and hidden-text injection detection (PyMuPDF).
Key file: `pdf_text.py`.
LLM calls and prompt templates do NOT belong here.
Called by `app/main.py` before sending document text to LLM providers.
