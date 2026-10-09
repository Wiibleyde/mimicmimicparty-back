export const env = {
  port: Number(process.env.PORT ?? 3000),
  frontOrigin: process.env.FRONT_ORIGIN ?? "http://localhost:5173",
  databaseUrl: process.env.DATABASE_URL,
};
