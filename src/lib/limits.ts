export type RateWindow = { max: number; windowMs: number };

const MINUTE_MS = 60_000;

export const limits = {
  bodyMaxBytes: 16 * 1024,
  globalRate: { max: 300, windowMs: MINUTE_MS },
  createRoomRate: { max: 10, windowMs: MINUTE_MS },
  joinRoomRate: { max: 30, windowMs: MINUTE_MS },
  roomPreviewRate: { max: 30, windowMs: MINUTE_MS },
  wsPayloadMaxBytes: 16 * 1024,
  wsMessages: { max: 20, windowMs: 1_000 },
  soundMaxBytes: 5 * 1024 * 1024,
  soundMaxDurationMs: 15_000,
  soundNameMaxLength: 60,
  soundAliasesMax: 10,
  soundCategoryMaxLength: 40,
  nicknameMaxLength: 20,
  pseudoMinLength: 3,
  emailMaxLength: 254,
  passwordMinLength: 8,
  passwordMaxLength: 128,
  registerRate: { max: 5, windowMs: MINUTE_MS },
  loginRate: { max: 10, windowMs: MINUTE_MS },
  profileRate: { max: 20, windowMs: MINUTE_MS },
  avatarMaxBytes: 2 * 1024 * 1024,
  avatarMaxDimension: 4096,
  avatarSize: 256,
  takeMaxDurationMs: 16_000,
  takeAudioMaxBytes: 512 * 1024,
  takeUploadRate: { max: 30, windowMs: MINUTE_MS },
  takeTranscodesMax: 4,
  maxRounds: 10,
} satisfies Record<string, number | RateWindow>;
