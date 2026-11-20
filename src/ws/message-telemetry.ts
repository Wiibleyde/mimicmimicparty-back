import { type Span, SpanKind } from "@opentelemetry/api";
import { instruments } from "../infra/metrics";
import { telemetryAttributes, tracer } from "../infra/telemetry";

type HandledMessage = { type: string; settled?: Promise<void> };

export function countRateLimitedMessage() {
  instruments().wsMessages.add(1, { [telemetryAttributes.wsMessageType]: "rate_limited" });
}

export function traceMessage(
  spanAttributes: Record<string, string>,
  handle: (span: Span) => HandledMessage,
) {
  tracer.startActiveSpan("ws", { kind: SpanKind.SERVER, attributes: spanAttributes }, (span) => {
    const start = performance.now();
    const { type, settled } = handle(span);
    const attributes = { [telemetryAttributes.wsMessageType]: type };
    span.updateName(`ws ${type}`);
    span.setAttributes(attributes);
    const finish = () => {
      span.end();
      instruments().wsMessages.add(1, attributes);
      instruments().wsMessageDuration.record((performance.now() - start) / 1000, attributes);
    };
    if (settled) settled.finally(finish);
    else finish();
  });
}
