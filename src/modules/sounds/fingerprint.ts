export async function fingerprint(file: Blob): Promise<string> {
  return new Bun.CryptoHasher("sha256").update(await file.arrayBuffer()).digest("hex");
}
