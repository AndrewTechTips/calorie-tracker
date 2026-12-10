import { beforeEach, expect, test, vi } from "vitest";
import { onAccountChange, readAccountItem, setAccount, writeAccountItem } from "../../src/data/accountStorage";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  setAccount(null);
});

test("each account has its own value", () => {
  setAccount("alice");
  writeAccountItem("x", "1");
  setAccount("bob");
  expect(readAccountItem("x")).toBeNull();
  writeAccountItem("x", "2");
  setAccount("alice");
  expect(readAccountItem("x")).toBe("1");
});

test("the old device-wide value goes to the first account that has none, once", () => {
  store.set("x", "old");
  store.set("x:alice", "hers");
  setAccount("alice");
  expect(readAccountItem("x")).toBe("hers");
  setAccount("bob");
  expect(readAccountItem("x")).toBe("old");
  expect(store.has("x")).toBe(false);
  setAccount("carol");
  expect(readAccountItem("x")).toBeNull();
});

test("writing first claims it too, so nobody adopts it later", () => {
  store.set("x", "old");
  setAccount("alice");
  writeAccountItem("x", "new");
  expect([...store]).toEqual([["x:alice", "new"]]);
});

test("a value that must not be adopted stays where it is", () => {
  store.set("x", "old");
  setAccount("alice");
  expect(readAccountItem("x", { adopt: false })).toBeNull();
  expect(store.get("x")).toBe("old");
});

test("signed out: nothing read, nothing written", () => {
  store.set("x", "old");
  expect(readAccountItem("x")).toBeNull();
  writeAccountItem("x", "new");
  expect([...store]).toEqual([["x", "old"]]);
});

test("blocked storage reads as absent and never throws", () => {
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => {} });
  setAccount("alice");
  expect(readAccountItem("x")).toBeNull();
  expect(() => writeAccountItem("x", "1")).not.toThrow();
});

test("listeners hear a change of account, not a repeat, until they leave", () => {
  const heard = vi.fn();
  const stop = onAccountChange(heard);
  setAccount("alice");
  setAccount("alice");
  expect(heard).toHaveBeenCalledTimes(1);
  stop();
  setAccount("bob");
  expect(heard).toHaveBeenCalledTimes(1);
});
