# Python FastAPI Worker Bridge (Reference Blueprint)

Optional local worker service scheduled for Part 2–3 to handle Python-native OSINT, document parsing, FFmpeg metadata orchestration, and local OCR pipelines over loopback (`127.0.0.1`).

The Node.js backend inspects whether `python3`, `ffmpeg`, and `tesseract` binaries are installed and reports their true availability via `GET /api/health`.
