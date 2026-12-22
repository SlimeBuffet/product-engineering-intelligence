import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

import { exportJWK, generateKeyPair, generateSecret, SignJWT } from "jose";

import {
  AuthenticationUnavailableError,
  OidcJwtAuthAdapter,
  createAuthAdapterFromEnvironment,
} from "../dist/index.js";

const issuer = "http://127.0.0.1:32189/issuer";
const audience = "pei-api";

async function withJwksServer(publicJwk, run) {
  let currentJwks = Array.isArray(publicJwk) ? publicJwk : [publicJwk];
  const server = createServer((_request, response) => {
    response.writeHead(200, {
      "content-type": "application/json",
      "cache-control": "public, max-age=300",
    });
    response.end(JSON.stringify({ keys: currentJwks }));
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await run({
      issuer: `${baseUrl}/issuer`,
      jwksUrl: `${baseUrl}/jwks`,
      rotate: (nextJwk) => {
        currentJwks = Array.isArray(nextJwk) ? nextJwk : [nextJwk];
      },
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function makeRsaKeys(kid = "test-key") {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = kid;
  publicJwk.use = "sig";
  publicJwk.alg = "RS256";
  return { publicJwk, privateKey, kid };
}

async function makeEs256Keys(kid = "ec-test-key") {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = kid;
  publicJwk.use = "sig";
  publicJwk.alg = "ES256";
  return { publicJwk, privateKey, kid };
}

async function signAccessToken(privateKey, kid, overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const clientId =
    overrides.client_id === null
      ? undefined
      : (overrides.client_id ?? "pei-test-client");
  const jti =
    overrides.jti === null
      ? undefined
      : (overrides.jti ?? "test-access-token-id");
  const typ = overrides.typ === null ? undefined : (overrides.typ ?? "at+jwt");
  const claims = {
    iss: overrides.iss ?? issuer,
    aud: overrides.aud ?? audience,
    sub: overrides.sub ?? "external-user-123",
    scope: overrides.scope ?? "workspace:read project:write",
    iat: overrides.iat ?? now,
    exp: overrides.exp ?? now + 300,
  };

  const token = new SignJWT({
    scope: claims.scope,
    ...(clientId ? { client_id: clientId } : {}),
  })
    .setProtectedHeader({
      alg: overrides.alg ?? "RS256",
      kid,
      ...(typ ? { typ } : {}),
    })
    .setIssuer(claims.iss)
    .setAudience(claims.aud)
    .setSubject(claims.sub)
    .setIssuedAt(claims.iat)
    .setExpirationTime(claims.exp);

  if (jti) token.setJti(jti);
  return token.sign(privateKey);
}

test("accepts a correctly signed access token and derives an issuer-scoped opaque actor ID", async () => {
  const keys = await makeRsaKeys();
  await withJwksServer(keys.publicJwk, async ({ issuer, jwksUrl }) => {
    const adapter = new OidcJwtAuthAdapter({
      issuer,
      audience,
      jwksUrl,
      allowInsecureLoopback: true,
    });
    const token = await signAccessToken(keys.privateKey, keys.kid, {
      iss: issuer,
    });

    const identity = await adapter.authenticate({
      authorizationHeader: `Bearer ${token}`,
    });

    assert.ok(identity);
    assert.match(identity.actorId, /^act_[a-f0-9]{64}$/);
    assert.notEqual(identity.actorId, "external-user-123");
    assert.equal(identity.issuer, issuer);
    assert.equal(identity.subject, "external-user-123");
    assert.deepEqual(identity.scopes, ["workspace:read", "project:write"]);
    assert.ok(identity.expiresAt > identity.issuedAt);
  });
});

test("accepts a correctly signed ES256 access token", async () => {
  const keys = await makeEs256Keys();
  await withJwksServer(keys.publicJwk, async ({ issuer, jwksUrl }) => {
    const adapter = new OidcJwtAuthAdapter({
      issuer,
      audience,
      jwksUrl,
      allowInsecureLoopback: true,
    });
    const token = await signAccessToken(keys.privateKey, keys.kid, {
      iss: issuer,
      alg: "ES256",
    });

    const identity = await adapter.authenticate({
      authorizationHeader: `Bearer ${token}`,
    });

    assert.ok(identity);
    assert.equal(identity.issuer, issuer);
    assert.equal(identity.subject, "external-user-123");
  });
});

test("refreshes the active adapter's JWKS when a new signing key appears during rollover", async () => {
  const oldKeys = await makeRsaKeys("rotation-old-key");
  const newKeys = await makeRsaKeys("rotation-new-key");
  await withJwksServer(
    oldKeys.publicJwk,
    async ({ issuer, jwksUrl, rotate }) => {
      const adapter = new OidcJwtAuthAdapter({
        issuer,
        audience,
        jwksUrl,
        allowInsecureLoopback: true,
      });
      const oldToken = await signAccessToken(oldKeys.privateKey, oldKeys.kid, {
        iss: issuer,
      });
      const newToken = await signAccessToken(newKeys.privateKey, newKeys.kid, {
        iss: issuer,
      });

      const oldIdentity = await adapter.authenticate({
        authorizationHeader: `Bearer ${oldToken}`,
      });
      assert.ok(oldIdentity);

      // Publish an overlapping key set after the adapter has cached the old
      // set. Advance the clock past jose's 30-second refresh cooldown so an
      // unknown kid causes the same adapter to retrieve the updated JWKS.
      rotate([oldKeys.publicJwk, newKeys.publicJwk]);
      const originalDateNow = Date.now;
      Date.now = () => originalDateNow() + 31_000;
      let newIdentity;
      try {
        newIdentity = await adapter.authenticate({
          authorizationHeader: `Bearer ${newToken}`,
        });
      } finally {
        Date.now = originalDateNow;
      }

      const overlappingOldIdentity = await adapter.authenticate({
        authorizationHeader: `Bearer ${oldToken}`,
      });
      assert.ok(newIdentity);
      assert.ok(overlappingOldIdentity);
      assert.equal(newIdentity.subject, "external-user-123");
      assert.equal(overlappingOldIdentity.subject, "external-user-123");
    },
  );
});
test("rejects missing, malformed, and non-Bearer credentials without trusting alternate headers", async () => {
  const keys = await makeRsaKeys();
  await withJwksServer(keys.publicJwk, async ({ issuer, jwksUrl }) => {
    const adapter = new OidcJwtAuthAdapter({
      issuer,
      audience,
      jwksUrl,
      allowInsecureLoopback: true,
    });

    assert.equal(await adapter.authenticate({}), null);
    assert.equal(
      await adapter.authenticate({
        authorizationHeader: "Basic YWRtaW46cGFzcw==",
      }),
      null,
    );
    assert.equal(
      await adapter.authenticate({
        authorizationHeader: "Bearer not-a-jwt",
      }),
      null,
    );
    assert.equal(
      await adapter.authenticate({
        authorizationHeader: "Bearer token.one.two extra",
      }),
      null,
    );
  });
});

test("rejects combined duplicate Bearer credentials and oversized access tokens", async () => {
  const keys = await makeRsaKeys();
  await withJwksServer(keys.publicJwk, async ({ issuer, jwksUrl }) => {
    const adapter = new OidcJwtAuthAdapter({
      issuer,
      audience,
      jwksUrl,
      allowInsecureLoopback: true,
    });
    const validToken = await signAccessToken(keys.privateKey, keys.kid, {
      iss: issuer,
    });
    const oversizedToken = await signAccessToken(keys.privateKey, keys.kid, {
      iss: issuer,
      scope: "x".repeat(17_000),
    });

    assert.equal(
      await adapter.authenticate({
        authorizationHeader: `Bearer ${validToken}, Bearer ${validToken}`,
      }),
      null,
    );
    assert.ok(oversizedToken.length > 16_384);
    assert.equal(
      await adapter.authenticate({
        authorizationHeader: `Bearer ${oversizedToken}`,
      }),
      null,
    );
  });
});

test("accepts the full RFC 9068 media type spelling", async () => {
  const keys = await makeRsaKeys();
  await withJwksServer(keys.publicJwk, async ({ issuer, jwksUrl }) => {
    const adapter = new OidcJwtAuthAdapter({
      issuer,
      audience,
      jwksUrl,
      allowInsecureLoopback: true,
    });
    const token = await signAccessToken(keys.privateKey, keys.kid, {
      iss: issuer,
      typ: "application/at+jwt",
    });

    const identity = await adapter.authenticate({
      authorizationHeader: `Bearer ${token}`,
    });
    assert.ok(identity);
  });
});

test("rejects ID tokens and JWTs missing RFC 9068 access-token identifiers", async () => {
  const keys = await makeRsaKeys();
  await withJwksServer(keys.publicJwk, async ({ issuer, jwksUrl }) => {
    const adapter = new OidcJwtAuthAdapter({
      issuer,
      audience,
      jwksUrl,
      allowInsecureLoopback: true,
    });
    const invalidTokens = [
      await signAccessToken(keys.privateKey, keys.kid, {
        iss: issuer,
        typ: "JWT",
      }),
      await signAccessToken(keys.privateKey, keys.kid, {
        iss: issuer,
        iat: Math.floor(Date.now() / 1000) - 7200,
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
      await signAccessToken(keys.privateKey, keys.kid, {
        iss: issuer,
        typ: null,
      }),
      await signAccessToken(keys.privateKey, keys.kid, {
        iss: issuer,
        client_id: null,
      }),
      await signAccessToken(keys.privateKey, keys.kid, {
        iss: issuer,
        jti: null,
      }),
      await signAccessToken(keys.privateKey, keys.kid, {
        iss: issuer,
        iat: Math.floor(Date.now() / 1000) + 300,
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    ];

    for (const token of invalidTokens) {
      assert.equal(
        await adapter.authenticate({
          authorizationHeader: `Bearer ${token}`,
        }),
        null,
      );
    }
  });
});

test("preserves the exact configured OIDC issuer string", async () => {
  const keys = await makeRsaKeys();
  await withJwksServer(keys.publicJwk, async ({ jwksUrl }) => {
    const exactIssuer = "https://IDENTITY.example:443/issuer";
    const adapter = new OidcJwtAuthAdapter({
      issuer: exactIssuer,
      audience,
      jwksUrl,
      allowInsecureLoopback: true,
    });
    const token = await signAccessToken(keys.privateKey, keys.kid, {
      iss: exactIssuer,
    });

    const identity = await adapter.authenticate({
      authorizationHeader: `Bearer ${token}`,
    });
    assert.ok(identity);
    assert.equal(identity.issuer, exactIssuer);
  });
});

test("rejects invalid signatures, issuers, audiences, and expired tokens", async () => {
  const keys = await makeRsaKeys();
  const attackerKeys = await makeRsaKeys("attacker-key");

  await withJwksServer(keys.publicJwk, async ({ issuer, jwksUrl }) => {
    const adapter = new OidcJwtAuthAdapter({
      issuer,
      audience,
      jwksUrl,
      allowInsecureLoopback: true,
    });

    const badSignature = await signAccessToken(
      attackerKeys.privateKey,
      attackerKeys.kid,
      { iss: issuer },
    );
    assert.equal(
      await adapter.authenticate({
        authorizationHeader: `Bearer ${badSignature}`,
      }),
      null,
    );

    const wrongIssuer = await signAccessToken(keys.privateKey, keys.kid, {
      iss: "https://attacker.example",
    });
    assert.equal(
      await adapter.authenticate({
        authorizationHeader: `Bearer ${wrongIssuer}`,
      }),
      null,
    );

    const wrongAudience = await signAccessToken(keys.privateKey, keys.kid, {
      iss: issuer,
      aud: "another-api",
    });
    assert.equal(
      await adapter.authenticate({
        authorizationHeader: `Bearer ${wrongAudience}`,
      }),
      null,
    );

    const expired = await signAccessToken(keys.privateKey, keys.kid, {
      iss: issuer,
      iat: Math.floor(Date.now() / 1000) - 600,
      exp: Math.floor(Date.now() / 1000) - 300,
    });
    assert.equal(
      await adapter.authenticate({
        authorizationHeader: `Bearer ${expired}`,
      }),
      null,
    );
  });
});

test("does not allow unsecured or symmetric algorithms when the JWKS policy expects asymmetric signatures", async () => {
  const keys = await makeRsaKeys();
  const symmetricKey = await generateSecret("HS256");

  await withJwksServer(keys.publicJwk, async ({ issuer, jwksUrl }) => {
    const adapter = new OidcJwtAuthAdapter({
      issuer,
      audience,
      jwksUrl,
      allowInsecureLoopback: true,
    });

    const token = await new SignJWT({
      scope: "workspace:admin",
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject("attacker")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(symmetricKey);

    assert.equal(
      await adapter.authenticate({
        authorizationHeader: `Bearer ${token}`,
      }),
      null,
    );
  });
});

test("uses bounded token-age, clock-skew, and URL policies", async () => {
  const keys = await makeRsaKeys();

  assert.throws(
    () =>
      new OidcJwtAuthAdapter({
        issuer: "http://identity.example/issuer",
        audience,
        jwksUrl: "https://identity.example/jwks",
      }),
    /must use HTTPS/,
  );
  assert.throws(
    () =>
      new OidcJwtAuthAdapter({
        issuer: "https://identity.example/issuer",
        audience,
        jwksUrl: "https://identity.example/jwks",
        allowedAlgorithms: ["ES256"],
      }),
    /RS256 must remain enabled for RFC 9068/,
  );
  assert.throws(
    () =>
      new OidcJwtAuthAdapter({
        issuer: "https://identity.example/issuer?tenant=untrusted",
        audience,
        jwksUrl: "https://identity.example/jwks",
      }),
    /AUTH_ISSUER must not contain query parameters/,
  );
  assert.throws(
    () =>
      new OidcJwtAuthAdapter({
        issuer: "https://identity.example/issuer",
        audience,
        jwksUrl: "https://identity.example/jwks#fragment",
      }),
    /must not contain credentials or a fragment/,
  );
  assert.throws(
    () =>
      new OidcJwtAuthAdapter({
        issuer: "https://identity.example/issuer",
        audience,
        jwksUrl: "https://user:password@identity.example/jwks",
      }),
    /must not contain credentials/,
  );

  assert.throws(
    () =>
      new OidcJwtAuthAdapter({
        issuer: "https://identity.example/issuer",
        audience,
        jwksUrl: "https://identity.example/jwks",
        jwksCacheMaxAgeMs: 29_999,
      }),
    /jwksCacheMaxAgeMs must be an integer between 30000 and 3600000/,
  );
  assert.throws(
    () =>
      new OidcJwtAuthAdapter({
        issuer: "https://identity.example/issuer",
        audience,
        jwksUrl: "https://identity.example/jwks",
        jwksCacheMaxAgeMs: 3_600_001,
      }),
    /jwksCacheMaxAgeMs must be an integer between 30000 and 3600000/,
  );

  await withJwksServer(keys.publicJwk, async ({ issuer, jwksUrl }) => {
    assert.throws(
      () =>
        new OidcJwtAuthAdapter({
          issuer,
          audience,
          jwksUrl,
          allowInsecureLoopback: true,
          maxTokenAgeSeconds: 1,
        }),
      /between 60 and 86400/,
    );
  });
});

test("production configuration fails closed and partial OIDC configuration is rejected", () => {
  assert.throws(
    () => createAuthAdapterFromEnvironment({ NODE_ENV: "production" }),
    /must be configured before starting in production/,
  );
  assert.throws(
    () =>
      createAuthAdapterFromEnvironment({
        NODE_ENV: "development",
        AUTH_ISSUER: "https://identity.example/issuer",
      }),
    /must be configured together/,
  );
});

test("production accepts HTTPS trust settings and rejects loopback HTTP issuer or JWKS URLs", () => {
  const secureEnvironment = {
    NODE_ENV: "production",
    AUTH_ISSUER: "https://identity.example/issuer",
    AUTH_AUDIENCE: "pei-api",
    AUTH_JWKS_URL: "https://identity.example/.well-known/jwks.json",
  };

  assert.ok(
    createAuthAdapterFromEnvironment(secureEnvironment) instanceof
      OidcJwtAuthAdapter,
  );

  assert.throws(
    () =>
      createAuthAdapterFromEnvironment({
        ...secureEnvironment,
        AUTH_ISSUER: "http://127.0.0.1:8080/issuer",
      }),
    /must use HTTPS/,
  );
  assert.throws(
    () =>
      createAuthAdapterFromEnvironment({
        ...secureEnvironment,
        AUTH_JWKS_URL: "http://127.0.0.1:8080/jwks",
      }),
    /must use HTTPS/,
  );
});

test("development configuration permits no auth adapter but validates complete configuration", () => {
  assert.equal(
    createAuthAdapterFromEnvironment({ NODE_ENV: "development" }),
    undefined,
  );

  const adapter = createAuthAdapterFromEnvironment({
    NODE_ENV: "development",
    AUTH_ISSUER: "http://127.0.0.1:8080/issuer",
    AUTH_AUDIENCE: "pei-api",
    AUTH_JWKS_URL: "http://127.0.0.1:8080/jwks",
  });

  assert.ok(adapter instanceof OidcJwtAuthAdapter);
});

test("rejects invalid authentication environment policy values before startup", () => {
  const baseEnvironment = {
    NODE_ENV: "test",
    AUTH_ISSUER: "https://identity.example/issuer",
    AUTH_AUDIENCE: "pei-api",
    AUTH_JWKS_URL: "https://identity.example/jwks",
  };
  const invalidPolicies = [
    {
      field: "AUTH_ALLOWED_ALGORITHMS",
      value: "HS256",
      message: /must include RS256/,
    },
    {
      field: "AUTH_MAX_TOKEN_AGE_SECONDS",
      value: "59",
      message:
        /AUTH_MAX_TOKEN_AGE_SECONDS must be an integer between 60 and 86400/,
    },
    {
      field: "AUTH_CLOCK_TOLERANCE_SECONDS",
      value: "61",
      message:
        /AUTH_CLOCK_TOLERANCE_SECONDS must be an integer between 0 and 60/,
    },
    {
      field: "AUTH_JWKS_TIMEOUT_MS",
      value: "499",
      message: /AUTH_JWKS_TIMEOUT_MS must be an integer between 500 and 30000/,
    },
    {
      field: "AUTH_JWKS_CACHE_MAX_AGE_MS",
      value: "29999",
      message:
        /AUTH_JWKS_CACHE_MAX_AGE_MS must be an integer between 30000 and 3600000/,
    },
  ];

  for (const policy of invalidPolicies) {
    assert.throws(
      () =>
        createAuthAdapterFromEnvironment({
          ...baseEnvironment,
          [policy.field]: policy.value,
        }),
      policy.message,
      `expected ${policy.field}=${policy.value} to be rejected`,
    );
  }
});

test("surfaces identity-provider key-fetch failures as a safe service-unavailable error", async () => {
  const keys = await makeRsaKeys();
  const adapter = new OidcJwtAuthAdapter({
    issuer: "https://identity.example/issuer",
    audience,
    jwksUrl: "http://127.0.0.1:1/unreachable",
    allowInsecureLoopback: true,
    jwksTimeoutMs: 500,
  });
  const token = await signAccessToken(keys.privateKey, keys.kid, {
    iss: "https://identity.example/issuer",
  });

  await assert.rejects(
    adapter.authenticate({ authorizationHeader: `Bearer ${token}` }),
    AuthenticationUnavailableError,
  );
});
test("rejects a removed signing key after the cached JWKS expires", async () => {
  const oldKeys = await makeRsaKeys("rotation-removed-key");
  const newKeys = await makeRsaKeys("rotation-current-key");

  await withJwksServer(
    oldKeys.publicJwk,
    async ({ issuer, jwksUrl, rotate }) => {
      const adapter = new OidcJwtAuthAdapter({
        issuer,
        audience,
        jwksUrl,
        allowInsecureLoopback: true,
        jwksCacheMaxAgeMs: 30_000,
      });
      const oldToken = await signAccessToken(oldKeys.privateKey, oldKeys.kid, {
        iss: issuer,
      });
      const newToken = await signAccessToken(newKeys.privateKey, newKeys.kid, {
        iss: issuer,
      });

      assert.ok(
        await adapter.authenticate({
          authorizationHeader: `Bearer ${oldToken}`,
        }),
      );

      // Publish only the replacement key. Once the cached set expires, the
      // active adapter must refresh before accepting the replacement token.
      rotate(newKeys.publicJwk);
      const originalDateNow = Date.now;
      Date.now = () => originalDateNow() + 31_000;
      try {
        const newIdentity = await adapter.authenticate({
          authorizationHeader: `Bearer ${newToken}`,
        });
        assert.ok(newIdentity);
        assert.equal(newIdentity.subject, "external-user-123");

        // The refreshed set no longer contains the old key. A token signed
        // with that removed key must not remain valid after cache expiry.
        assert.equal(
          await adapter.authenticate({
            authorizationHeader: `Bearer ${oldToken}`,
          }),
          null,
        );
      } finally {
        Date.now = originalDateNow;
      }
    },
  );
});
test("rejects JWKS redirects without following them", async () => {
  const keys = await makeRsaKeys();
  let redirectedRequestReached = false;

  const destinationServer = createServer((_request, response) => {
    redirectedRequestReached = true;
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ keys: [keys.publicJwk] }));
  });
  await new Promise((resolve, reject) => {
    destinationServer.once("error", reject);
    destinationServer.listen(0, "127.0.0.1", resolve);
  });

  const destinationAddress = destinationServer.address();
  assert.ok(destinationAddress && typeof destinationAddress === "object");
  const destinationUrl = `http://127.0.0.1:${destinationAddress.port}/jwks`;

  const redirectServer = createServer((_request, response) => {
    response.writeHead(302, { location: destinationUrl });
    response.end();
  });
  await new Promise((resolve, reject) => {
    redirectServer.once("error", reject);
    redirectServer.listen(0, "127.0.0.1", resolve);
  });

  const redirectAddress = redirectServer.address();
  assert.ok(redirectAddress && typeof redirectAddress === "object");
  const baseUrl = `http://127.0.0.1:${redirectAddress.port}`;

  try {
    const adapter = new OidcJwtAuthAdapter({
      issuer: `${baseUrl}/issuer`,
      audience,
      jwksUrl: `${baseUrl}/jwks`,
      allowInsecureLoopback: true,
    });
    const token = await signAccessToken(keys.privateKey, keys.kid, {
      iss: `${baseUrl}/issuer`,
    });

    await assert.rejects(
      adapter.authenticate({ authorizationHeader: `Bearer ${token}` }),
      AuthenticationUnavailableError,
    );
    assert.equal(redirectedRequestReached, false);
  } finally {
    await Promise.all(
      [redirectServer, destinationServer].map(
        (server) =>
          new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
          }),
      ),
    );
  }
});
