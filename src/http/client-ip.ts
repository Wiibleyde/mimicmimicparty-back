import { BlockList, isIP } from "node:net";

export type ClientIpConfig = { header?: string; trustedProxies: string[] };

function ipType(address: string) {
  return isIP(address) === 6 ? "ipv6" : "ipv4";
}

function trustedList(entries: string[]) {
  const list = new BlockList();
  for (const entry of entries) {
    const [address = "", prefix] = entry.split("/");
    const maxPrefix = isIP(address) === 6 ? 128 : 32;
    if (
      !isIP(address) ||
      (prefix !== undefined && !(/^\d+$/.test(prefix) && Number(prefix) <= maxPrefix))
    ) {
      throw new Error(`TRUSTED_PROXIES : "${entry}" n'est ni une IP ni une plage CIDR`);
    }
    if (prefix === undefined) list.addAddress(address, ipType(address));
    else list.addSubnet(address, Number(prefix), ipType(address));
  }
  return list;
}

export function createClientIpResolver({ header, trustedProxies }: ClientIpConfig) {
  if (header && trustedProxies.length === 0) {
    throw new Error(
      "CLIENT_IP_HEADER est défini sans TRUSTED_PROXIES : l'en-tête serait toujours ignoré",
    );
  }
  const trusted = trustedList(trustedProxies);
  const isTrusted = (address: string) =>
    isIP(address) !== 0 && trusted.check(address, ipType(address));

  return (remoteAddress: string | undefined, headerValue: string | undefined) => {
    if (!remoteAddress) return undefined;
    const forwarded = header && headerValue ? headerValue.split(",").map((ip) => ip.trim()) : [];
    const chain = [...forwarded.filter(Boolean), remoteAddress];
    // Chaque proxy ajoute à droite l'adresse qui lui parle : en partant de la connexion TCP et en retirant
    // les proxys de confiance, la première adresse restante est le client.
    let client = chain.pop() as string;
    while (chain.length > 0 && isTrusted(client)) client = chain.pop() as string;
    return client;
  };
}

export function warnMissingClientIp(
  config: { nodeEnv: string; header?: string },
  log: { warn: (message: string) => void },
) {
  if (config.nodeEnv !== "production" || config.header) return;
  log.warn(
    "CLIENT_IP_HEADER is not set: behind a reverse proxy, every client shares the proxy's rate limit quota",
  );
}

/** Un client IPv6 dispose en général d'un /64 entier : la clé de limite de débit est ce préfixe. */
export function ipRateKey(address: string): string {
  if (isIP(address) !== 6) return address;
  const canonical = new URL(`http://[${address.split("%")[0]}]`).hostname.slice(1, -1);
  const [head = "", tail] = canonical.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const fill =
    tail === undefined ? [] : Array<string>(8 - headGroups.length - tailGroups.length).fill("0");
  const groups = [...headGroups, ...fill, ...tailGroups];
  if (groups.slice(0, 5).every((g) => Number.parseInt(g, 16) === 0) && groups[5] === "ffff") {
    return canonical;
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}
