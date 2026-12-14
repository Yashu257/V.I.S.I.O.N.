import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getAllDefaultProfiles } from '@vision/assistant-profiles';
import type {
  AssistantId,
  AssistantProfile,
  Conversation,
  Device,
  Message,
  MessageMetadata,
  MessageRole,
  PairingStatus,
  UpdateSettingsInput,
  UserSettings,
  VoiceSettings,
} from '@vision/shared-types';
import { MIGRATIONS } from './migrations.js';

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  sttProvider: 'faster-whisper',
  ttsProvider: 'piper',
  vadProvider: 'silero',
  vadThreshold: 0.5,
  silenceDurationMs: 850,
  bargeInEnabled: true,
  echoCancellation: true,
  noiseSuppression: true,
  inputDeviceId: 'default',
  outputDeviceId: 'default',
  muted: false,
};

export class VisionDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string = './data/vision.db') {
    if (dbPath !== ':memory:') {
      const resolved = path.resolve(dbPath);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      this.db = new DatabaseSync(resolved);
    } else {
      this.db = new DatabaseSync(':memory:');
    }

    this.db.exec('PRAGMA foreign_keys = ON;');
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }

    this.runMigrations();
    this.seedDefaults();
  }

  private runMigrations(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS _migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    const appliedRows = this.db.prepare('SELECT version FROM _migrations').all() as Array<{ version: number }>;
    const applied = new Set(appliedRows.map((r) => r.version));

    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      this.db.exec('BEGIN;');
      try {
        this.db.exec(migration.sql);
        this.db
          .prepare('INSERT INTO _migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(migration.version, migration.name, new Date().toISOString());
        this.db.exec('COMMIT;');
      } catch (error) {
        this.db.exec('ROLLBACK;');
        throw error;
      }
    }
  }

  private seedDefaults(): void {
    const upsertProfile = this.db.prepare(`
      INSERT INTO assistant_profiles (
        id, name, display_name, role_title, description, personality,
        responsibilities_json, capability_boundaries_json, system_prompt,
        response_style, voice_configuration_json, colors_json, is_active, is_default
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        display_name = excluded.display_name,
        role_title = excluded.role_title,
        description = excluded.description,
        personality = excluded.personality,
        responsibilities_json = excluded.responsibilities_json,
        capability_boundaries_json = excluded.capability_boundaries_json,
        system_prompt = excluded.system_prompt,
        response_style = excluded.response_style,
        colors_json = excluded.colors_json,
        is_default = excluded.is_default
    `);

    for (const profile of getAllDefaultProfiles()) {
      upsertProfile.run(
        profile.id,
        profile.name,
        profile.displayName,
        profile.roleTitle,
        profile.description,
        profile.personality,
        JSON.stringify(profile.responsibilities),
        JSON.stringify(profile.capabilityBoundaries),
        profile.systemPrompt,
        profile.responseStyle,
        JSON.stringify(profile.voiceConfiguration),
        JSON.stringify(profile.colors),
        profile.isActive ? 1 : 0,
        profile.isDefault ? 1 : 0
      );
    }

    const existingSettings = this.db.prepare('SELECT id FROM user_settings WHERE id = ?').get('default');
    if (!existingSettings) {
      this.db
        .prepare(
          `INSERT INTO user_settings (id, theme, language, selected_assistant, startup_enabled, voice_settings_json)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run('default', 'warm', 'en-US', 'vision', 1, JSON.stringify(DEFAULT_VOICE_SETTINGS));
    }
  }

  listAssistants(): AssistantProfile[] {
    const rows = this.db
      .prepare('SELECT * FROM assistant_profiles ORDER BY is_default DESC, id ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapAssistantRow(row));
  }

  getAssistant(id: AssistantId): AssistantProfile | null {
    const row = this.db
      .prepare('SELECT * FROM assistant_profiles WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapAssistantRow(row) : null;
  }

  private mapAssistantRow(row: Record<string, unknown>): AssistantProfile {
    return {
      id: row.id as AssistantId,
      name: row.name as string,
      displayName: row.display_name as string,
      roleTitle: row.role_title as string,
      description: row.description as string,
      personality: row.personality as string,
      responsibilities: JSON.parse(row.responsibilities_json as string),
      capabilityBoundaries: JSON.parse(row.capability_boundaries_json as string),
      systemPrompt: row.system_prompt as string,
      responseStyle: row.response_style as string,
      voiceConfiguration: JSON.parse(row.voice_configuration_json as string),
      colors: JSON.parse(row.colors_json as string),
      isActive: Boolean(row.is_active),
      isDefault: Boolean(row.is_default),
    };
  }

  createConversation(assistantId: AssistantId, title?: string): Conversation {
    const now = new Date().toISOString();
    const id = randomUUID();
    const resolvedTitle = title?.trim() || `Conversation with ${assistantId.toUpperCase()}`;

    this.db
      .prepare(
        `INSERT INTO conversations (id, assistant_id, title, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(id, assistantId, resolvedTitle, now, now);

    return {
      id,
      assistantId,
      title: resolvedTitle,
      createdAt: now,
      updatedAt: now,
    };
  }

  listConversations(assistantId?: AssistantId, limit: number = 50): Conversation[] {
    const rows = assistantId
      ? (this.db
          .prepare('SELECT * FROM conversations WHERE assistant_id = ? ORDER BY updated_at DESC LIMIT ?')
          .all(assistantId, limit) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM conversations ORDER BY updated_at DESC LIMIT ?')
          .all(limit) as Array<Record<string, unknown>>);

    return rows.map((row) => ({
      id: row.id as string,
      assistantId: row.assistant_id as AssistantId,
      title: row.title as string,
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string,
    }));
  }

  getConversation(id: string): (Conversation & { messages: Message[] }) | null {
    const row = this.db
      .prepare('SELECT * FROM conversations WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;

    const messages = this.getMessages(id);
    return {
      id: row.id as string,
      assistantId: row.assistant_id as AssistantId,
      title: row.title as string,
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string,
      messages,
    };
  }

  updateConversationTitle(id: string, title: string): void {
    this.db
      .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?')
      .run(title, new Date().toISOString(), id);
  }

  deleteConversation(id: string): boolean {
    const res = this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
    return res.changes > 0;
  }

  addMessage(
    conversationId: string,
    role: MessageRole,
    content: string,
    metadata?: MessageMetadata
  ): Message {
    const id = randomUUID();
    const timestamp = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO messages (id, conversation_id, role, content, timestamp, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, conversationId, role, content, timestamp, metadata ? JSON.stringify(metadata) : null);

    this.db
      .prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
      .run(timestamp, conversationId);

    return {
      id,
      conversationId,
      role,
      content,
      timestamp,
      metadata,
    };
  }

  getMessages(conversationId: string, limit: number = 200): Message[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM messages WHERE conversation_id = ?
         ORDER BY timestamp ASC, rowid ASC LIMIT ?`
      )
      .all(conversationId, limit) as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      id: row.id as string,
      conversationId: row.conversation_id as string,
      role: row.role as MessageRole,
      content: row.content as string,
      timestamp: row.timestamp as string,
      metadata: row.metadata_json ? (JSON.parse(row.metadata_json as string) as MessageMetadata) : undefined,
    }));
  }

  getSettings(): UserSettings {
    const row = this.db
      .prepare('SELECT * FROM user_settings WHERE id = ?')
      .get('default') as Record<string, unknown>;

    return {
      id: row.id as string,
      theme: row.theme as 'light' | 'warm',
      language: row.language as string,
      selectedAssistant: row.selected_assistant as AssistantId,
      startupEnabled: Boolean(row.startup_enabled),
      voiceSettings: {
        ...DEFAULT_VOICE_SETTINGS,
        ...JSON.parse(row.voice_settings_json as string),
      },
    };
  }

  updateSettings(patch: UpdateSettingsInput): UserSettings {
    const current = this.getSettings();
    const next: UserSettings = {
      ...current,
      theme: patch.theme ?? current.theme,
      language: patch.language ?? current.language,
      selectedAssistant: patch.selectedAssistant ?? current.selectedAssistant,
      startupEnabled: patch.startupEnabled ?? current.startupEnabled,
      voiceSettings: {
        ...current.voiceSettings,
        ...(patch.voiceSettings ?? {}),
      },
    };

    this.db
      .prepare(
        `UPDATE user_settings
         SET theme = ?, language = ?, selected_assistant = ?, startup_enabled = ?, voice_settings_json = ?
         WHERE id = ?`
      )
      .run(
        next.theme,
        next.language,
        next.selectedAssistant,
        next.startupEnabled ? 1 : 0,
        JSON.stringify(next.voiceSettings),
        'default'
      );

    return next;
  }

  registerDevice(
    deviceName: string,
    deviceType: 'desktop' | 'android',
    pairingStatus: PairingStatus,
    tokenHash: string
  ): Device {
    const id = randomUUID();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO devices (id, device_name, device_type, pairing_status, token_hash, last_connected_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, deviceName, deviceType, pairingStatus, tokenHash, now);

    return {
      id,
      deviceName,
      deviceType,
      pairingStatus,
      tokenHash,
      lastConnectedAt: now,
    };
  }

  listDevices(): Device[] {
    const rows = this.db
      .prepare('SELECT id, device_name, device_type, pairing_status, last_connected_at FROM devices ORDER BY last_connected_at DESC')
      .all() as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      id: row.id as string,
      deviceName: row.device_name as string,
      deviceType: row.device_type as 'desktop' | 'android',
      pairingStatus: row.pairing_status as PairingStatus,
      lastConnectedAt: row.last_connected_at as string,
    }));
  }

  getDeviceByTokenHash(tokenHash: string): Device | null {
    const row = this.db
      .prepare('SELECT * FROM devices WHERE token_hash = ? AND pairing_status = ?')
      .get(tokenHash, 'paired') as Record<string, unknown> | undefined;

    if (!row) return null;
    this.db
      .prepare('UPDATE devices SET last_connected_at = ? WHERE id = ?')
      .run(new Date().toISOString(), row.id as string);

    return {
      id: row.id as string,
      deviceName: row.device_name as string,
      deviceType: row.device_type as 'desktop' | 'android',
      pairingStatus: row.pairing_status as PairingStatus,
      tokenHash: row.token_hash as string,
      lastConnectedAt: row.last_connected_at as string,
    };
  }

  revokeDevice(deviceId: string): boolean {
    const res = this.db
      .prepare('UPDATE devices SET pairing_status = ? WHERE id = ?')
      .run('revoked', deviceId);
    return res.changes > 0;
  }

  close(): void {
    this.db.close();
  }
}
