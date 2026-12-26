import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db.ts';
import { DATA_ROOT } from '../security.ts';

export const APK_STORE_ROOT = process.env.SENTOOL_APK_STORAGE_DIR
  ? path.resolve(process.env.SENTOOL_APK_STORAGE_DIR)
  : path.resolve(DATA_ROOT, 'apk-store');

export const APK_FILES_DIR = path.join(APK_STORE_ROOT, 'apks');
export const APK_ICONS_DIR = path.join(APK_STORE_ROOT, 'icons');
export const APK_SCREENSHOTS_DIR = path.join(APK_STORE_ROOT, 'screenshots');
export const APK_CHUNKS_DIR = path.join(APK_STORE_ROOT, 'chunks');

export const APK_MAX_UPLOAD_BYTES = Math.max(
  1,
  Number(process.env.SENTOOL_APK_MAX_MB || 150)
) * 1024 * 1024;

export const APK_USER_QUOTA_BYTES = Math.max(
  10,
  Number(process.env.SENTOOL_APK_QUOTA_MB || 500)
) * 1024 * 1024;

export function ensureApkStorageDirs(): void {
  for (const dir of [
    APK_STORE_ROOT,
    APK_FILES_DIR,
    APK_ICONS_DIR,
    APK_SCREENSHOTS_DIR,
    APK_CHUNKS_DIR,
  ]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }
}

export function initApkDistSchema(): void {
  ensureApkStorageDirs();

  db.exec(`
    CREATE TABLE IF NOT EXISTS apk_users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      quota_bytes INTEGER NOT NULL DEFAULT ${APK_USER_QUOTA_BYTES},
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS apk_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES apk_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS apk_apps (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      package_name TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Utilities',
      icon_file TEXT,
      is_public INTEGER NOT NULL DEFAULT 1,
      total_downloads INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES apk_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS apk_versions (
      id TEXT PRIMARY KEY,
      app_id TEXT NOT NULL,
      version_name TEXT NOT NULL,
      version_code INTEGER NOT NULL DEFAULT 1,
      changelog TEXT NOT NULL DEFAULT '',
      original_file_name TEXT NOT NULL,
      stored_file_name TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      sha512 TEXT NOT NULL,
      security_status TEXT NOT NULL,
      security_report_json TEXT NOT NULL,
      download_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (app_id) REFERENCES apk_apps(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS apk_screenshots (
      id TEXT PRIMARY KEY,
      app_id TEXT NOT NULL,
      stored_file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (app_id) REFERENCES apk_apps(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS apk_downloads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      app_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      downloaded_at TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (app_id) REFERENCES apk_apps(id) ON DELETE CASCADE,
      FOREIGN KEY (version_id) REFERENCES apk_versions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS apk_reports (
      id TEXT PRIMARY KEY,
      app_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      reporter_ip_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      FOREIGN KEY (app_id) REFERENCES apk_apps(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS apk_chunk_uploads (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      target_app_id TEXT,
      original_file_name TEXT NOT NULL,
      total_size_bytes INTEGER NOT NULL,
      received_bytes INTEGER NOT NULL DEFAULT 0,
      temp_file_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES apk_users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_apk_apps_owner ON apk_apps(owner_id);
    CREATE INDEX IF NOT EXISTS idx_apk_apps_public ON apk_apps(is_public, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_apk_versions_app ON apk_versions(app_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_apk_reports_app ON apk_reports(app_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_apk_sessions_user ON apk_sessions(user_id);
  `);
}
