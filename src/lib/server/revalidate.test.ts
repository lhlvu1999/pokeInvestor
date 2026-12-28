import { beforeEach, describe, expect, it, vi } from "vitest";

// A plain stand-in for next/cache: what it does on each call is set per test.
const stub = vi.hoisted(() => ({
  calls: [] as Array<[string, string | undefined]>,
  behave: (() => {}) as () => void,
}));
vi.mock("next/cache", () => ({
  revalidatePath: (path: string, type?: string) => {
    stub.calls.push([path, type]);
    stub.behave();
  },
}));

import { revalidatePath } from "./revalidate";

beforeEach(() => {
  stub.calls.length = 0;
  stub.behave = () => {};
});

describe("revalidatePath outside a request", () => {
  it("passes the path (and type) on to Next when there is a request", () => {
    revalidatePath("/items");
    revalidatePath("/items/abc", "page");
    expect(stub.calls).toEqual([
      ["/items", undefined],
      ["/items/abc", "page"],
    ]);
  });

  it("does nothing, and does not throw, when there is no request (a script)", () => {
    stub.behave = () => {
      throw new Error(
        'Invariant: static generation store missing in revalidatePath("/")',
      );
    };
    let threw = false;
    try {
      revalidatePath("/");
    } catch {
      threw = true;
    }
    expect(threw).toBe(false);
    expect(stub.calls).toHaveLength(1);
  });

  it("still raises any other error", () => {
    stub.behave = () => {
      throw new Error("something else broke");
    };
    let message = "";
    try {
      revalidatePath("/");
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    }
    expect(message).toBe("something else broke");
  });

  it("still raises something that is not an Error at all", () => {
    stub.behave = () => {
      throw "plain text";
    };
    let thrown: unknown = null;
    try {
      revalidatePath("/");
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBe("plain text");
  });
});
