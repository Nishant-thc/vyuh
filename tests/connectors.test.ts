import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  verifyPassword,
} from "@/lib/crypto";
import { parseServerLogPayload } from "@/lib/connectors/log-parser";

describe("Credential Vault & Password Auth (AES-256-GCM + scrypt)", () => {
  it("encrypts and decrypts OAuth refresh tokens round-trip", () => {
    const original = JSON.stringify({ refreshToken: "1//0g_secret_token", apiKey: "bing_123" });
    const encrypted = encryptSecret(original);
    expect(encrypted).not.toContain("1//0g_secret_token");
    expect(decryptSecret(encrypted)).toBe(original);
  });

  it("hashes and verifies user passwords with scrypt", () => {
    const hash = hashPassword("StrongAgencyPass!2026");
    expect(verifyPassword("StrongAgencyPass!2026", hash)).toBe(true);
    expect(verifyPassword("WrongPassword", hash)).toBe(false);
  });
});

describe("Multi-Server Crawler Log Parser (Cloudflare, Nginx/Apache, CloudFront/Vercel)", () => {
  it("parses Cloudflare JSON logs and skips human browser traffic", () => {
    const payload = JSON.stringify([
      {
        EdgeStartTimestamp: "2026-12-02T10:00:00Z",
        ClientRequestURI: "/pricing",
        EdgeResponseStatus: 200,
        ClientRequestUserAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)",
      },
      {
        EdgeStartTimestamp: "2026-12-02T10:01:00Z",
        ClientRequestURI: "/docs",
        EdgeResponseStatus: 200,
        ClientRequestUserAgent: "ChatGPT-User/1.0",
      },
      {
        EdgeStartTimestamp: "2026-12-02T10:02:00Z",
        ClientRequestURI: "/",
        EdgeResponseStatus: 200,
        ClientRequestUserAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0",
      },
    ]);

    const res = parseServerLogPayload(payload, "CLOUDFLARE");
    expect(res.totalLinesParsed).toBe(3);
    expect(res.nonBotSkipped).toBe(1);
    expect(res.hits).toHaveLength(2);
    expect(res.hits[0].botFamily).toBe("Googlebot");
    expect(res.hits[1].botCategory).toBe("AI_ASSISTANT");
  });

  it("parses Nginx / Apache Combined Log Format lines accurately", () => {
    const clf = [
      '66.249.66.1 - - [02/Dec/2026:10:15:01 +0000] "GET /blog/seo HTTP/1.1" 200 18420 "-" "Mozilla/5.0 (compatible; GPTBot/1.2)"',
      '52.167.144.8 - - [02/Dec/2026:10:21:00 +0000] "GET /old-url HTTP/1.1" 404 512 "-" "Mozilla/5.0 (compatible; bingbot/2.0)"',
    ].join("\n");

    const res = parseServerLogPayload(clf, "NGINX_APACHE");
    expect(res.hits).toHaveLength(2);
    expect(res.hits[0]).toMatchObject({
      date: "2026-12-02",
      url: "/blog/seo",
      statusCode: 200,
      botFamily: "GPTBot",
      botCategory: "AI_TRAINING",
    });
    expect(res.hits[1]).toMatchObject({
      url: "/old-url",
      statusCode: 404,
      botFamily: "Bingbot",
    });
  });

  it("parses AWS CloudFront W3C tab-separated logs", () => {
    const cfTsv = [
      "#Version: 1.0",
      "2026-12-02\t11:02:19\tBOM52\t9800\t3.88.12.4\tGET\texample.com\t/guide\t200\t-\tClaudeBot%2F1.0",
    ].join("\n");

    const res = parseServerLogPayload(cfTsv, "CLOUDFRONT_VERCEL");
    expect(res.hits).toHaveLength(1);
    expect(res.hits[0]).toMatchObject({
      date: "2026-12-02",
      url: "/guide",
      statusCode: 200,
      botFamily: "ClaudeBot",
      botCategory: "AI_ASSISTANT",
    });
  });
});
