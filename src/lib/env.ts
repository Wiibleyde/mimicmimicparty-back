const livekitUrl = process.env.LIVEKIT_URL;

export const env = {
  port: Number(process.env.PORT ?? 3000),
  nodeEnv: process.env.NODE_ENV ?? "development",
  logLevel: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info"),
  sentry: {
    dsn: process.env.SENTRY_DSN,
    release: process.env.SENTRY_RELEASE,
  },
  otlpEndpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
  roundStartDelayMs: Number(process.env.ROUND_START_DELAY_MS ?? 2_000),
  frontOrigin: process.env.FRONT_ORIGIN ?? "http://localhost:5173",
  clientIpHeader: process.env.CLIENT_IP_HEADER || undefined,
  trustedProxies: (process.env.TRUSTED_PROXIES ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean),
  adminApiKey: process.env.ADMIN_API_KEY || undefined,
  livekit: {
    url: livekitUrl,
    apiUrl: process.env.LIVEKIT_API_URL || livekitUrl?.replace(/^ws/, "http"),
    apiKey: process.env.LIVEKIT_API_KEY,
    apiSecret: process.env.LIVEKIT_API_SECRET,
  },
  databaseUrl: process.env.DATABASE_URL,
  garageAdmin: {
    url: process.env.GARAGE_ADMIN_URL,
    token: process.env.GARAGE_ADMIN_TOKEN,
  },
  s3: {
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION,
    bucket: process.env.S3_BUCKET,
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  },
};
