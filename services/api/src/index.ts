import { loadConfig } from './config.js';
import { createVisionServer } from './app.js';

const config = loadConfig();
const ctx = createVisionServer(config);

ctx.server.listen(config.port, config.host, () => {
  console.log(`[VISION API] Listening on http://${config.host}:${config.port}`);
  console.log(`[VISION API] WebSocket on ws://${config.host}:${config.port}/ws`);
  console.log(`[VISION API] LLM Provider: ${config.llmProvider} (${config.llmModel})`);
});

const shutdown = async (signal: string) => {
  console.log(`[VISION API] Received ${signal}, shutting down gracefully...`);
  await ctx.close();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
