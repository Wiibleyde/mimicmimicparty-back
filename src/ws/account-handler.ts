import { upgradeWebSocket } from "@hono/bun";
import { Hono } from "hono";
import { errorBody } from "../http/errors";
import { rejectForeignOrigin } from "../http/middlewares/origin-check";
import { errorReporter } from "../infra/sentry";
import { env } from "../lib/env";
import { limits } from "../lib/limits";
import { logger } from "../lib/logger";
import { currentAccount, loadAccount, requireAccount } from "../modules/auth/middleware";
import { accountService } from "../modules/auth/service";
import { accountConnected, accountDisconnected, forwardAccountEvents } from "./account-broadcast";
import { registerAccountSocket, releaseAccountSocket } from "./account-sockets";
import { POLICY_VIOLATION } from "./handler";
import { messageQuota } from "./message-quota";
import { enforceSanctions, notifySubmissionReviews } from "./moderation-notices";

forwardAccountEvents();
enforceSanctions();
notifySubmissionReviews();

export const accountWsRoutes = new Hono().get(
  "/ws/account",
  rejectForeignOrigin(() => env.frontOrigin),
  loadAccount(accountService),
  requireAccount,
  upgradeWebSocket((c) => {
    const { id: userId } = currentAccount(c);
    const log = logger.child({ userId });
    const withinQuota = messageQuota(limits.wsMessages);
    const fail = (err: unknown) => {
      log.error({ err }, "Account WebSocket presence failed");
      errorReporter.capture(err, { userId });
    };

    return {
      onOpen(_event, ws) {
        registerAccountSocket(userId, ws);
        log.info("Account WebSocket connected");
        accountConnected(userId, ws).catch(fail);
      },
      onMessage(_event, ws) {
        if (!withinQuota()) ws.close(POLICY_VIOLATION, "Too many messages");
      },
      onClose(event, ws) {
        log.info({ closeCode: event.code }, "Account WebSocket disconnected");
        releaseAccountSocket(userId, ws);
        accountDisconnected(userId).catch(fail);
      },
    };
  }),
  (c) => c.json(errorBody("UPGRADE_REQUIRED", "Expected a WebSocket upgrade"), 426),
);
