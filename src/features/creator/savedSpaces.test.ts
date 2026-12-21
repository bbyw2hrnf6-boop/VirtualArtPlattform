import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changeSavedSpace, readSavedSpaces } from "./savedSpaces";

describe("saved Space links on this device", () => {
  let records: Map<string, string>;
  beforeEach(() => {
    records = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => records.get(key),
      setItem: (key: string, value: string) => records.set(key, value),
      removeItem: (key: string) => records.delete(key),
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  it("isolates accounts, deduplicates links and clears the last bookmark", () => {
    changeSavedSpace("a", "gallery-1", true);
    changeSavedSpace("a", "gallery-1", true);
    expect([...records.values()]).toEqual(['["gallery-1"]']);
    expect(readSavedSpaces("b")).toEqual([]);
    expect(readSavedSpaces("")).toEqual([]);
    expect(readSavedSpaces("a")).toEqual(["gallery-1"]);
    changeSavedSpace("a", "gallery-1", false);
    expect(records.size).toBe(0);
  });
  it("rejects links with arbitrary paths and malformed local values", () => {
    expect(() => changeSavedSpace("a", "other/path", true)).toThrow();
    expect(() => changeSavedSpace("", "id", true)).toThrow();
    changeSavedSpace("a", "gallery-1", true);
    const key = [...records.keys()][0];
    records.set(key, '["abc", 1, null, "other/path", "abc"]');
    expect(readSavedSpaces("a")).toEqual(["abc"]);
    records.set(key, "corrupt");
    expect(readSavedSpaces("a")).toEqual([]);
  });
});
