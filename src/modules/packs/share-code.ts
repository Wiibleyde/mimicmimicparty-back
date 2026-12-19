const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const LENGTH = 8;

export const SHARE_CODE_PATTERN = new RegExp(`^[${ALPHABET}]{${LENGTH}}$`);

// 256 est un multiple de 32 (taille de l'alphabet) : le modulo ne biaise aucun caractère.
export function newShareCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(LENGTH));
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}
