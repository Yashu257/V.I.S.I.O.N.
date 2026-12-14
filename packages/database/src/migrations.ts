export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS assistant_profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role_title TEXT NOT NULL,
        description TEXT NOT NULL,
        personality TEXT NOT NULL,
        responsibilities_json TEXT NOT NULL,
        capability_boundaries_json TEXT NOT NULL,
        system_prompt TEXT NOT NULL,
        response_style TEXT NOT NULL,
        voice_configuration_json TEXT NOT NULL,
        colors_json TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        is_default INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        assistant_id TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (assistant_id) REFERENCES assistant_profiles(id)
      );

      CREATE INDEX IF NOT EXISTS idx_conversations_assistant_updated
        ON conversations(assistant_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('system', 'user', 'assistant')),
        content TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        metadata_json TEXT,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conversation_ts
        ON messages(conversation_id, timestamp ASC);

      CREATE TABLE IF NOT EXISTS user_settings (
        id TEXT PRIMARY KEY,
        theme TEXT NOT NULL DEFAULT 'warm',
        language TEXT NOT NULL DEFAULT 'en-US',
        selected_assistant TEXT NOT NULL DEFAULT 'vision',
        startup_enabled INTEGER NOT NULL DEFAULT 1,
        voice_settings_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        device_name TEXT NOT NULL,
        device_type TEXT NOT NULL CHECK (device_type IN ('desktop', 'android')),
        pairing_status TEXT NOT NULL CHECK (pairing_status IN ('pending', 'paired', 'revoked')),
        token_hash TEXT,
        last_connected_at TEXT NOT NULL
      );
    `,
  },
];
