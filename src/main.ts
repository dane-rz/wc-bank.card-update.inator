import { loadConfig } from './config.js';
import { createApp } from './entrypoints/http/app.js';
import { SystemClock } from './infrastructure/clock/system-clock.js';

const config = loadConfig();
const app = createApp({ clock: new SystemClock() });

app.listen(config.port, (error) => {
  if (error) {
    console.error(`Could not start on port ${config.port}:`, error);
    process.exitCode = 1;
    return;
  }
  console.log(`Listening on port ${config.port}`);
});
