// Starts a gateway: the core's configuration and the bricks' read from the environment (every problem listed at once,
// then the process stops), the app built and listening, a clean stop on SIGTERM and SIGINT. See README.md.

import { buildApp } from './app.js';
import { checkPorts, type Brick, type BrickLoader } from './bricks.js';
import { ConfigError, loadConfig, type Config, type Env } from './config.js';

/** The configuration and the bricks, or every problem with them. */
export function configure(loadBricks: BrickLoader, env: Env = process.env): { config: Config; bricks: Brick[] } {
  const problems: string[] = [];
  const collect = <T>(read: () => T): T | null => {
    try {
      return read();
    } catch (err) {
      if (!(err instanceof ConfigError)) throw err;
      problems.push(...err.problems);
      return null;
    }
  };
  const config = collect(() => loadConfig(env));
  const bricks = collect(() => loadBricks(env)) ?? [];
  if (config) collect(() => checkPorts(config, bricks));
  if (!config || problems.length > 0) throw new ConfigError(problems);
  return { config, bricks };
}

export async function start(loadBricks: BrickLoader): Promise<void> {
  let configured: { config: Config; bricks: Brick[] };
  try {
    configured = configure(loadBricks);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error(err.message);
    process.exit(1);
  }
  const { config, bricks } = configured;

  const app = buildApp(config, { bricks });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutdown requested');
    await app.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  try {
    await app.listen({ port: config.port, host: config.host });
    app.log.info(`gateway listening on ${config.host}:${config.port}`);
  } catch (err) {
    app.log.error({ err }, 'the gateway could not start');
    process.exit(1);
  }
}
