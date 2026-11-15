import { describe, expect, it } from "vitest";
import { ConfirmLocationInput, CreateTaskInput, detectLang, LocationSearchInput } from "@/modules/task/inputs";

describe("request input", () => {
  it.each([
    undefined,
    null,
    {},
    { requestText: 42 },
    { requestText: "" },
    { requestText: "   short  " },
    { requestText: "x".repeat(2001) },
  ])("rejects %o", (raw) => {
    expect(CreateTaskInput.safeParse(raw).success).toBe(false);
  });

  it("trims and accepts a real request", () => {
    const r = CreateTaskInput.parse({ requestText: "  8 seconds of the Lucky entrance  " });
    expect(r.requestText).toBe("8 seconds of the Lucky entrance");
  });

  it("detects the request language", () => {
    expect(detectLang("I need a vertical clip of Venice Beach")).toBe("en");
    expect(detectLang("在 Venice Beach 海滨步道拍一个 10 秒的电影感镜头")).toBe("zh");
    expect(detectLang("Shoot the 好莱坞 sign from Lake Hollywood Park at sunset, horizontal")).toBe("en");
  });
});

describe("location input", () => {
  const base = { label: "Lucky", shootLat: 43.07, shootLng: -89.39 };

  it("accepts a manual position without Google data", () => {
    const r = ConfirmLocationInput.parse(base);
    expect(r.googlePlace).toBeNull();
    expect(r.shootHeadingDeg).toBeNull();
  });

  it.each([
    { ...base, shootLat: 91 },
    { ...base, shootLng: -181 },
    { ...base, shootLat: Number.NaN },
    { ...base, label: "  " },
    { ...base, shootHeadingDeg: 360 },
    { ...base, googlePlace: { placeId: "", displayName: "x", formattedAddress: "y", lat: 0, lng: 0 } },
    { label: "Lucky" },
  ])("rejects invalid location %#", (raw) => {
    expect(ConfirmLocationInput.safeParse(raw).success).toBe(false);
  });

  it("requires a meaningful search query", () => {
    expect(LocationSearchInput.safeParse({ q: " a " }).success).toBe(false);
    expect(LocationSearchInput.safeParse({ q: "Lucky Madison" }).success).toBe(true);
  });
});
