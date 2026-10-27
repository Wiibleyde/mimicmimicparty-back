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
