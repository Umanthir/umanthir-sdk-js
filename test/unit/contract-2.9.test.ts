import { describe, expect, it } from "vitest";
import {
  AuthenticationError,
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
  Umanthir,
  ValidationError,
} from "../../src/index.js";
import { fakeFetch, json } from "./helpers.js";

const API = "https://api.umanthir.com";
const KEY = "um_test_secret_key";

function client(...replies: Parameters<typeof fakeFetch>) {
  const fake = fakeFetch(...replies);
  return {
    umanthir: new Umanthir({ fetch: fake.fetch, logLevel: "off", maxRetries: 0, apiKey: KEY }),
    calls: fake.calls,
  };
}

function error(status: number, message: string, code?: string): Response {
  return json({ error: { status_code: status, message, code } }, status);
}

function header(init: RequestInit, name: string): string | null {
  return new Headers(init.headers).get(name);
}

const META = {
  attribution: "© CipSoft GmbH.",
  client_version: "2026-12-01_97d0963444e1",
  published_at: "2026-12-01T12:00:00Z",
};
const THAIS = {
  x: 32356,
  y: 32210,
  z: 7,
  area: { id: 1, name: "Thais" },
  subarea: { id: 10, name: "Thais City" },
};
const LIST = {
  ...META,
  page: 1,
  per_page: 50,
  total: 1,
  total_pages: 1,
  npcs: [
    { id: "ab-dendriel-guard", name: "Ab'Dendriel Guard", locations: [THAIS], trades_count: 2 },
  ],
};
const DETAIL = {
  ...META,
  npc: {
    id: "ab-dendriel-guard",
    name: "Ab'Dendriel Guard",
    locations: [THAIS],
    trades: [
      {
        item_id: 3031,
        item_name: "gold coin",
        location: null,
        buy_price: null,
        sell_price: 10,
        currency: { type: "gold" },
      },
    ],
  },
};

describe("wiki.rawNpcs", () => {
  it("searches without filters and sends the apiKey", async () => {
    const { umanthir, calls } = client(json(LIST));
    await expect(umanthir.wiki.rawNpcs()).resolves.toEqual(LIST);
    expect(calls[0]?.url).toBe(`${API}/v2/wiki/npcs/locations`);
    expect(calls[0]?.url).not.toContain(KEY);
    expect(header(calls[0]?.init ?? {}, "authorization")).toBe(`Bearer ${KEY}`);
  });

  it("sends every filter", async () => {
    const { umanthir, calls } = client(json(LIST));
    await umanthir.wiki.rawNpcs({
      name: " guard ",
      area: "Thais",
      subarea: "Thais City & Port",
      z: 0,
      item: 3031,
      page: 1000,
    });
    const url = new URL(calls[0]?.url ?? "");
    expect(url.pathname).toBe("/v2/wiki/npcs/locations");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      name: "guard",
      area: "Thais",
      subarea: "Thais City & Port",
      z: "0",
      item: "3031",
      page: "1000",
    });
  });

  it("leaves out the filters set to undefined", async () => {
    const { umanthir, calls } = client(json(LIST));
    await umanthir.wiki.rawNpcs({ name: undefined, z: 15, item: undefined });
    expect(calls[0]?.url).toBe(`${API}/v2/wiki/npcs/locations?z=15`);
  });

  it.each([
    [{ name: "" }],
    [{ name: "x".repeat(101) }],
    [{ area: "x".repeat(101) }],
    [{ area: 7 }],
    [{ subarea: "   " }],
    [{ subarea: "x".repeat(101) }],
    [{ z: -1 }],
    [{ z: 16 }],
    [{ z: "7" }],
    [{ item: 0 }],
    [{ item: 10_000_000 }],
    [{ item: 1.5 }],
    [{ page: 0 }],
    [{ page: 1001 }],
    [{ page: 1.5 }],
  ])("rejects %j before any request", async (filters) => {
    const { umanthir, calls } = client();
    await expect(umanthir.wiki.rawNpcs(filters as never)).rejects.toBeInstanceOf(ValidationError);
    expect(calls).toHaveLength(0);
  });

  it("400 invalid_field is BadRequestError", async () => {
    const { umanthir } = client(error(400, "Invalid field.", "invalid_field"));
    await expect(umanthir.wiki.rawNpcs({ z: 7 })).rejects.toBeInstanceOf(BadRequestError);
  });

  it("401 token_required is AuthenticationError with the code", async () => {
    const { umanthir } = client(error(401, "This route needs a token.", "token_required"));
    const err = await umanthir.wiki.rawNpcs().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AuthenticationError);
    expect((err as AuthenticationError).code).toBe("token_required");
    expect(String(err)).not.toContain(KEY);
  });

  it("503 is ServiceUnavailableError with reason items_unavailable", async () => {
    const { umanthir } = client(error(503, "Items data unavailable."));
    const err = await umanthir.wiki.rawNpcs().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceUnavailableError);
    expect((err as ServiceUnavailableError).reason).toBe("items_unavailable");
  });
});

describe("wiki.rawNpc", () => {
  it("GET /v2/wiki/npcs/locations/{id}", async () => {
    const { umanthir, calls } = client(json(DETAIL));
    await expect(umanthir.wiki.rawNpc("ab-dendriel-guard")).resolves.toEqual(DETAIL);
    expect(calls[0]?.url).toBe(`${API}/v2/wiki/npcs/locations/ab-dendriel-guard`);
    expect(header(calls[0]?.init ?? {}, "authorization")).toBe(`Bearer ${KEY}`);
  });

  it("accepts an id of 120 characters", async () => {
    const { umanthir, calls } = client(json(DETAIL));
    await umanthir.wiki.rawNpc("a".repeat(120));
    expect(calls).toHaveLength(1);
  });

  it.each([
    "",
    "Rashid",
    "ab dendriel",
    "-rashid",
    "rashid-",
    "ab--dendriel",
    "../rashid",
    "rashid/trades",
    "rashid?x=1",
    "rashid%2f",
    "a".repeat(121),
    7,
    undefined,
  ])("rejects %j before any request", async (id) => {
    const { umanthir, calls } = client();
    await expect(umanthir.wiki.rawNpc(id as string)).rejects.toBeInstanceOf(ValidationError);
    expect(calls).toHaveLength(0);
  });

  it("404 npc_not_found is NotFoundError with the code", async () => {
    const { umanthir } = client(error(404, "NPC not found.", "npc_not_found"));
    const err = await umanthir.wiki.rawNpc("nobody").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotFoundError);
    expect((err as NotFoundError).code).toBe("npc_not_found");
  });

  it("401 invalid_token is AuthenticationError", async () => {
    const { umanthir } = client(error(401, "Invalid token.", "invalid_token"));
    await expect(umanthir.wiki.rawNpc("rashid")).rejects.toBeInstanceOf(AuthenticationError);
  });
});

describe("wiki.npc", () => {
  it("returns map_locations as the API sends it", async () => {
    const body = {
      name: "Rashid",
      location: "Thais City.",
      map_locations: [
        { place: "Thais City", coordinates: "32356,32210,7:2", x: 32356, y: 32210, z: 7, zoom: 2 },
        { place: null, coordinates: "32330,31782,6", x: 32330, y: 31782, z: 6, zoom: null },
      ],
    };
    const { umanthir } = client(json(body));
    const npc = await umanthir.wiki.npc("rashid");
    expect(npc.map_locations).toEqual(body.map_locations);
  });
});
