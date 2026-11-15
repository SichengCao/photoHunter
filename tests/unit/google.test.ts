import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import { classifyCandidates, searchPlaces, streetViewMetadata, type PlaceCandidate } from "@/modules/location/google";

const place = (id: string, lat: number, lng: number): PlaceCandidate => ({
  placeId: id,
  displayName: id,
  formattedAddress: "",
  lat,
  lng,
  types: [],
});

const json =
  (body: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("place candidates", () => {
  it("classifies none, unique and ambiguous results", () => {
    expect(classifyCandidates([]).kind).toBe("not_found");
    // Two entrances of the same complex, ~150 m apart.
    expect(classifyCandidates([place("a", 34.0522, -118.2437), place("b", 34.0535, -118.2437)]).kind).toBe("unique");
    // "Main Street" in two different cities.
    expect(classifyCandidates([place("a", 34.0522, -118.2437), place("b", 34.1478, -118.1445)]).kind).toBe("ambiguous");
  });

  it("parses a Places Text Search response", async () => {
    const res = await searchPlaces("Lucky Madison", "en", {
      apiKey: "k",
      fetch: json({
        places: [
          {
            id: "p1",
            displayName: { text: "Lucky" },
            formattedAddress: "773 W Johnson St",
            location: { latitude: 43.07, longitude: -89.4 },
          },
        ],
      }),
    });
    expect(res.kind).toBe("unique");
    expect(res.candidates[0]).toMatchObject({ placeId: "p1", displayName: "Lucky", lat: 43.07 });
  });

  it("treats an empty response as not found", async () => {
    const res = await searchPlaces("zzzz", "en", { apiKey: "k", fetch: json({}) });
    expect(res.kind).toBe("not_found");
  });

  it("maps a rejected key to not_configured and server errors to upstream_error", async () => {
    await expect(searchPlaces("x y", "en", { apiKey: "bad", fetch: json({ error: {} }, 403) })).rejects.toMatchObject({
      code: "not_configured",
    });
    await expect(searchPlaces("x y", "en", { apiKey: "k", fetch: json({}, 500) })).rejects.toMatchObject({
      code: "upstream_error",
    });
  });

  it("maps a slow response to upstream_timeout", async () => {
    const hang: typeof fetch = (_i, init) =>
      new Promise((_r, reject) =>
        init?.signal?.addEventListener("abort", () => reject(new DOMException("t", "TimeoutError"))),
      );
    const err = await searchPlaces("x y", "en", { apiKey: "k", fetch: hang, timeoutMs: 20 }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe("upstream_timeout");
  });
});

describe("Street View metadata is optional", () => {
  it("reports coverage", async () => {
    const r = await streetViewMetadata(1, 2, {
      apiKey: "k",
      fetch: json({ status: "OK", date: "2025-06", location: { lat: 1, lng: 2 } }),
    });
    expect(r).toEqual({ status: "available", date: "2025-06", lat: 1, lng: 2 });
  });

  it("reports no coverage", async () => {
    expect(await streetViewMetadata(1, 2, { apiKey: "k", fetch: json({ status: "ZERO_RESULTS" }) })).toEqual({
      status: "none",
    });
  });

  it("never throws on failure", async () => {
    const boom: typeof fetch = async () => {
      throw new TypeError("network down");
    };
    expect((await streetViewMetadata(1, 2, { apiKey: "k", fetch: boom })).status).toBe("unknown");
    expect((await streetViewMetadata(1, 2, { apiKey: "k", fetch: json({}, 403) })).status).toBe("unknown");
    expect((await streetViewMetadata(1, 2, { apiKey: "k", fetch: json({ status: "REQUEST_DENIED" }) })).status).toBe(
      "unknown",
    );
  });
});
