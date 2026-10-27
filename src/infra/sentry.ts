import * as Sentry from "@sentry/bun";
import { env } from "../lib/env";

if (env.sentry.dsn) {
  Sentry.init({
    dsn: env.sentry.dsn,
    environment: env.nodeEnv,
    release: env.sentry.release,
  });
}

export const errorReporter = {
  capture(error: unknown, tags?: Record<string, string>) {
    Sentry.captureException(error, { tags });
  },
};
