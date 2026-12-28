import { loadConfig } from './config.js';
import { CardService } from './domain/card-service.js';
import { createApp } from './entrypoints/http/app.js';
import { SystemClock } from './infrastructure/clock/system-clock.js';
import { CmsClient } from './infrastructure/cms/cms-client.js';
import { CmsStub } from './infrastructure/cms/cms-stub.js';
import { ConsoleLogger } from './infrastructure/logging/console-logger.js';
import { loadFixtures, SEED_FIXTURES } from './infrastructure/seed.js';
import { InMemoryCardRepository } from './infrastructure/storage/in-memory-card-repository.js';

const config = loadConfig();
const clock = new SystemClock();
const logger = new ConsoleLogger(clock);
const stub = new CmsStub({ clock, random: Math.random, ...config.stub });
const cms = new CmsClient({ vendor: stub, timeoutMs: config.cmsTimeoutMs, clock, logger });
const repository = new InMemoryCardRepository();
loadFixtures(SEED_FIXTURES, { repository, cms: stub });
const cards = new CardService({ repository, cms, clock, logger, delayedAfterMs: config.delayedAfterMs });
const app = createApp({ clock, cards });

app.listen(config.port, (error) => {
  if (error) {
    console.error(`Could not start on port ${config.port}:`, error);
    process.exitCode = 1;
    return;
  }
  console.log(`Listening on port ${config.port}`);
});
