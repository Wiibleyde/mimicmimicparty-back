import { describe, expect, test } from "bun:test";
import { createClientIpResolver, warnMissingClientIp } from "./client-ip";

const client = "203.0.113.7";
const reverseProxy = "172.18.0.2";
const cloudflare = "173.245.48.10";

describe("IP du client", () => {
  test("prend l'adresse de la connexion sans en-tête configuré", () => {
    const resolve = createClientIpResolver({ trustedProxies: [] });
    expect(resolve(client, undefined)).toBe(client);
    expect(resolve(client, "198.51.100.1")).toBe(client);
  });

  test("lit l'en-tête derrière un reverse proxy de confiance", () => {
    const resolve = createClientIpResolver({
      header: "X-Forwarded-For",
      trustedProxies: [reverseProxy],
    });
    expect(resolve(reverseProxy, client)).toBe(client);
  });

  test("retire chaque proxy de confiance, plages CIDR comprises (reverse proxy + Cloudflare)", () => {
    const resolve = createClientIpResolver({
      header: "X-Forwarded-For",
      trustedProxies: ["172.16.0.0/12", "173.245.48.0/20"],
    });
    expect(resolve(reverseProxy, `${client}, ${cloudflare}`)).toBe(client);
  });

  test("s'arrête au premier maillon non fiable : une adresse forgée à gauche est ignorée", () => {
    const resolve = createClientIpResolver({
      header: "X-Forwarded-For",
      trustedProxies: [reverseProxy],
    });
    expect(resolve(reverseProxy, `1.2.3.4, ${client}`)).toBe(client);
  });

  test("ignore l'en-tête envoyé directement par une machine hors de la liste", () => {
    const resolve = createClientIpResolver({
      header: "X-Forwarded-For",
      trustedProxies: [reverseProxy],
    });
    expect(resolve(client, "198.51.100.1")).toBe(client);
  });

  test("garde l'adresse la plus à gauche si toute la chaîne est de confiance", () => {
    const resolve = createClientIpResolver({
      header: "X-Forwarded-For",
      trustedProxies: ["10.0.0.0/8"],
    });
    expect(resolve("10.0.0.1", "10.0.0.3, 10.0.0.2")).toBe("10.0.0.3");
  });

  test("gère IPv6 et les adresses IPv4 mappées en IPv6", () => {
    const resolve = createClientIpResolver({
      header: "X-Forwarded-For",
      trustedProxies: ["2001:db8::/32", reverseProxy],
    });
    expect(resolve("2001:db8::1", "2001:db8:ffff::5, 2a00:1450::1")).toBe("2a00:1450::1");
    expect(resolve(`::ffff:${reverseProxy}`, client)).toBe(client);
  });

  test("renvoie undefined sans adresse de connexion", () => {
    const resolve = createClientIpResolver({
      header: "X-Forwarded-For",
      trustedProxies: [reverseProxy],
    });
    expect(resolve(undefined, client)).toBeUndefined();
  });

  test("refuse une configuration invalide au démarrage", () => {
    expect(() => createClientIpResolver({ trustedProxies: ["pas-une-ip"] })).toThrow(
      "TRUSTED_PROXIES",
    );
    expect(() => createClientIpResolver({ trustedProxies: ["10.0.0.0/33"] })).toThrow(
      "TRUSTED_PROXIES",
    );
    expect(() => createClientIpResolver({ header: "X-Forwarded-For", trustedProxies: [] })).toThrow(
      "CLIENT_IP_HEADER",
    );
  });
});

describe("avertissement d'IP client", () => {
  const warnings = (config: Parameters<typeof warnMissingClientIp>[0]) => {
    const messages: string[] = [];
    warnMissingClientIp(config, { warn: (message) => messages.push(message) });
    return messages;
  };

  test("prévient une fois en production sans en-tête", () => {
    expect(warnings({ nodeEnv: "production" })).toHaveLength(1);
  });

  test("se tait en production avec un en-tête, et hors production", () => {
    expect(warnings({ nodeEnv: "production", header: "X-Forwarded-For" })).toEqual([]);
    expect(warnings({ nodeEnv: "development" })).toEqual([]);
  });
});
