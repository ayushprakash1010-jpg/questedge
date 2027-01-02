// Imported first in main.ts, so that a crash while the rest of the app loads is reported too.
import { initSentry } from './common/monitoring/sentry';

initSentry();
