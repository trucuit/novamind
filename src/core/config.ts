import { existsSync, mkdirSync } from 'fs';
import { dirname, resolve } from 'path';

export interface Config {
  ollama: {
    host: string;
    model: string;
  };
  server: {
    port: number;
    host: string;
  };
  db: {
    path: string;
  };
  rag: {
    chunkSize: number;
    chunkOverlap: number;
  };
  defaultPersona: string;
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const config: Config = {
    ollama: {
      host: process.env.OLLAMA_HOST || 'http://localhost:11434',
      model: process.env.OLLAMA_MODEL || 'dolphin3',
    },
    server: {
      port: parseInt(process.env.PORT || '3000', 10),
      host: process.env.HOST || '0.0.0.0',
    },
    db: {
      path: process.env.DB_PATH || './data/novamind.db',
    },
    rag: {
      chunkSize: parseInt(process.env.RAG_CHUNK_SIZE || '500', 10),
      chunkOverlap: parseInt(process.env.RAG_CHUNK_OVERLAP || '50', 10),
    },
    defaultPersona: process.env.DEFAULT_PERSONA || 'default',
  };

  // Ensure data directory exists
  const dbDir = dirname(resolve(config.db.path));
  if (!existsSync(dbDir)) {
    mkdirSync(dbDir, { recursive: true });
  }

  return { ...config, ...overrides };
}
