const INVISIBLE = /[\p{Cc}\p{Cf}]/gu;

/** Un pseudo qui n'en diffère que par un caractère invisible ou une forme Unicode équivalente est le même. */
export function normalizeNickname(nickname: string): string {
  return nickname.normalize("NFKC").replace(INVISIBLE, "").trim();
}

export function nicknameKey(nickname: string): string {
  return normalizeNickname(nickname).toLowerCase();
}

export function isValidNickname(nickname: string): boolean {
  return !/\p{Cc}/u.test(nickname) && normalizeNickname(nickname).length > 0;
}
