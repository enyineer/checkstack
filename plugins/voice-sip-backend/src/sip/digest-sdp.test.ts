import { describe, expect, it } from "bun:test";
import { buildAuthorization, selectChallenge } from "./digest";
import { buildAudioOffer, parseAudioSdp } from "./sdp";

describe("digest authentication", () => {
  it("matches the RFC 2617 MD5 qop=auth example", () => {
    const challenge = selectChallenge({
      values: [
        'Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"',
      ],
    });
    expect(challenge?.algorithm).toBe("MD5");
    const header = buildAuthorization({
      challenge: challenge!,
      credentials: { username: "Mufasa", password: "Circle Of Life" },
      method: "GET",
      uri: "/dir/index.html",
      nonceCount: 1,
      cnonce: "0a4f113b",
    });
    expect(header).toContain('response="6629fae49393a05397450978507c4ef1"');
    expect(header).toContain("nc=00000001");
    expect(header).toContain('opaque="5ccc069c403ebaf9f0171e9517f40e41"');
  });

  it("matches the RFC 7616 MD5 and SHA-256 examples", () => {
    const base =
      'realm="http-auth@example.org", qop="auth, auth-int", nonce="7ypf/xlj9XXwfDPEoM4URrv/xwf94BcCAzFZH4GiTo0v"';
    const args = {
      credentials: { username: "Mufasa", password: "Circle of Life" },
      method: "GET",
      uri: "/dir/index.html",
      nonceCount: 1,
      cnonce: "f2/wE4q74E6zIJEtWaHKaf5wv/H5QzzpXusqGemxURZJ",
    };
    const md5 = buildAuthorization({
      ...args,
      challenge: selectChallenge({
        values: [`Digest ${base}, algorithm=MD5`],
      })!,
    });
    expect(md5).toContain('response="8ca523f5e9506fed4657c9700eebdbec"');
    const sha = buildAuthorization({
      ...args,
      challenge: selectChallenge({
        values: [`Digest ${base}, algorithm=SHA-256`],
      })!,
    });
    expect(sha).toContain(
      'response="753927fa0e85d155564e2e272a28d1802ca10daf4496794697cf8db5856cb6c1"',
    );
    expect(sha).toContain("algorithm=SHA-256");
  });

  it("computes the legacy no-qop response", () => {
    const header = buildAuthorization({
      challenge: selectChallenge({
        values: ['Digest realm="asterisk", nonce="1234"'],
      })!,
      credentials: { username: "alice", password: "secret" },
      method: "INVITE",
      uri: "sip:100@host",
      nonceCount: 1,
    });
    expect(header).not.toContain("qop");
    expect(header).not.toContain("cnonce");
    expect(header).toMatch(/response="[0-9a-f]{32}"/);
  });

  it("prefers SHA-256 when several challenges are offered and rejects unsupported ones", () => {
    const chosen = selectChallenge({
      values: [
        'Digest realm="r", nonce="a", algorithm=MD5',
        'Digest realm="r", nonce="b", algorithm=SHA-256',
        'Digest realm="r", nonce="c", algorithm=SHA-512-256',
        'Basic realm="r"',
      ],
    });
    expect(chosen?.algorithm).toBe("SHA-256");
    expect(chosen?.nonce).toBe("b");
    expect(
      selectChallenge({
        values: ['Digest realm="r", nonce="c", algorithm=SHA-512-256'],
      }),
    ).toBeUndefined();
    expect(
      selectChallenge({
        values: ['Digest realm="r", nonce="c", qop="auth-int"'],
      }),
    ).toBeUndefined();
    expect(
      selectChallenge({ values: ['Digest realm="r", nonce="n", stale=TRUE'] })
        ?.stale,
    ).toBe(true);
  });
});

describe("SDP", () => {
  it("builds an offer with G.711 and telephone-event", () => {
    const sdp = buildAudioOffer({
      address: "192.0.2.10",
      rtpPort: 20_000,
      sessionId: "42",
    });
    expect(sdp).toContain("c=IN IP4 192.0.2.10\r\n");
    expect(sdp).toContain("m=audio 20000 RTP/AVP 0 8 101\r\n");
    expect(sdp).toContain("a=rtpmap:101 telephone-event/8000\r\n");
    expect(sdp).toContain("a=fmtp:101 0-15\r\n");
    expect(sdp.endsWith("\r\n")).toBe(true);
    const alawFirst = buildAudioOffer({
      address: "::1",
      rtpPort: 20_002,
      sessionId: "1",
      codecs: ["alaw", "ulaw"],
    });
    expect(alawFirst).toContain("c=IN IP6 ::1");
    expect(alawFirst).toContain("m=audio 20002 RTP/AVP 8 0 101");
  });

  it("parses an answer: codec, dtmf payload type, address", () => {
    const answer = parseAudioSdp({
      sdp: [
        "v=0",
        "o=- 1 1 IN IP4 10.1.1.1",
        "s=-",
        "c=IN IP4 10.1.1.1",
        "t=0 0",
        "m=audio 14000 RTP/AVP 8 96",
        "a=rtpmap:96 telephone-event/8000",
        "a=sendrecv",
        "",
      ].join("\r\n"),
    });
    expect(answer).toEqual({
      address: "10.1.1.1",
      port: 14_000,
      audio: { law: "alaw", payloadType: 8 },
      telephoneEventPayloadType: 96,
      direction: "sendrecv",
    });
  });

  it("prefers the media-level connection and flags hold and missing codecs", () => {
    const hold = parseAudioSdp({
      sdp: "v=0\r\nc=IN IP4 10.0.0.1\r\nm=audio 4000 RTP/AVP 0\r\nc=IN IP4 0.0.0.0\r\na=inactive\r\n",
    });
    expect(hold?.address).toBeUndefined();
    expect(hold?.direction).toBe("inactive");
    const media = parseAudioSdp({
      sdp: "v=0\r\nc=IN IP4 10.0.0.1\r\nm=audio 4000 RTP/AVP 0\r\nc=IN IP4 10.0.0.2\r\n",
    });
    expect(media?.address).toBe("10.0.0.2");
    const none = parseAudioSdp({
      sdp: "v=0\r\nc=IN IP4 10.0.0.1\r\nm=audio 4000 RTP/AVP 18\r\na=rtpmap:18 G729/8000\r\n",
    });
    expect(none?.audio).toBeUndefined();
    expect(
      parseAudioSdp({ sdp: "v=0\r\nm=video 4000 RTP/AVP 96\r\n" }),
    ).toBeUndefined();
  });

  it("has no usable answer when a packet could not be sent to its port", () => {
    const withPort = (port: string) =>
      parseAudioSdp({
        sdp: `v=0\r\nc=IN IP4 10.0.0.1\r\nm=audio ${port} RTP/AVP 0\r\n`,
      });
    for (const port of ["65536", "99999", "-1", "abc", "5e3", ""])
      expect(withPort(port)).toBeUndefined();
    expect(withPort("65535")?.port).toBe(65_535);
    expect(withPort("49170/2")?.port).toBe(49_170);
    expect(withPort("0")).toMatchObject({ address: undefined, port: 0 });
  });
});
