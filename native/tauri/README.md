# Tauri / Rust Native Adapter (Reference Blueprint)

This directory marks the clean architectural boundary between browser/web functionality and native desktop capabilities (Windows 10/11, macOS Intel & Apple Silicon, Linux).

Planned Part 2–4 responsibilities:
- Native read-only filesystem streaming for forensic disk carving.
- Authorized local network interface inspection via Rust crates.
- Scoped execution of bundled or user-installed `ffmpeg` and `tesseract` binaries.
- OS keychain integration for encrypted provider API credentials.

The active web/localhost runtime detects absence of `__TAURI_INTERNALS__` and accurately marks native-only modules as unavailable rather than simulating results.
