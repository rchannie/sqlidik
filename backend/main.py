"""Titik masuk server.

Di Vercel, file ini dibaca lewat pengaturan `[tool.vercel] entrypoint` di pyproject.toml.
Di laptop, jalankan `uvicorn main:app --reload`.
"""
from app.main import app  # noqa: F401
