import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface PronunciationEntry {
  id: string;
  displayName: string;
  phoneticGuide: string;
  spokenText: string;
  ipa: string;
  patterns: string[];
}

interface PronunciationConfig {
  entries: PronunciationEntry[];
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadDictionary(): PronunciationEntry[] {
  const candidates = [
    path.resolve(__dirname, '..', '..', '..', 'config', 'pronunciation.json'),
    path.resolve(process.cwd(), 'config', 'pronunciation.json'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as PronunciationConfig;
      return parsed.entries;
    }
  }
  throw new Error('Central pronunciation dictionary not found at config/pronunciation.json');
}

const DICTIONARY: PronunciationEntry[] = loadDictionary();

export function getPronunciationDictionary(): PronunciationEntry[] {
  return DICTIONARY;
}

export function normalizeForSpeech(text: string): string {
  let out = text;
  for (const entry of DICTIONARY) {
    for (const rawPattern of entry.patterns) {
      const re = new RegExp(rawPattern, 'g');
      out = out.replace(re, entry.spokenText);
    }
  }
  return out;
}
