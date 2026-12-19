import { describe, expect, test } from "bun:test";
import { createClientIpResolver, ipRateKey, warnMissingClientIp } from "./client-ip";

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

describe("clé de limite de débit", () => {
  test("laisse une adresse IPv4 telle quelle", () => {
    expect(ipRateKey("203.0.113.7")).toBe("203.0.113.7");
  });

  test("ramène deux adresses IPv6 d'un même /64 à la même clé, quelle que soit la notation", () => {
    const key = ipRateKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    expect(key).toBe("2001:db8:1:2::/64");
    expect(ipRateKey("2001:DB8:1:2::1")).toBe(key);
    expect(ipRateKey("2001:0db8:0001:0002:0:0:0:ffff")).toBe(key);
    expect(ipRateKey("2001:db8:1:3::1")).not.toBe(key);
  });

  test("traite les formes abrégées", () => {
    expect(ipRateKey("::1")).toBe("0:0:0:0::/64");
    expect(ipRateKey("2001:db8::")).toBe("2001:db8:0:0::/64");
  });

  test("garde entières les adresses IPv4 mappées", () => {
    expect(ipRateKey("::ffff:203.0.113.7")).not.toBe(ipRateKey("::ffff:203.0.113.8"));
    expect(ipRateKey("::FFFF:203.0.113.7")).toBe(ipRateKey("::ffff:cb00:7107"));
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
