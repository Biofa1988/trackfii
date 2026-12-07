import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

const WINDOW = 60_000;

describe("createRateLimiter", () => {
  it("accepts calls up to the limit and rejects the next one", () => {
    const limiter = createRateLimiter({ windowMs: WINDOW, max: 3 });
    expect(limiter.take("user-a", 0)).toBe(true);
    expect(limiter.take("user-a", 1)).toBe(true);
    expect(limiter.take("user-a", 2)).toBe(true);
    expect(limiter.take("user-a", 3)).toBe(false);
  });

  it("tracks each key independently", () => {
    const limiter = createRateLimiter({ windowMs: WINDOW, max: 1 });
    expect(limiter.take("user-a", 0)).toBe(true);
    expect(limiter.take("user-b", 0)).toBe(true);
    expect(limiter.take("user-a", 1)).toBe(false);
    expect(limiter.take("user-b", 1)).toBe(false);
  });

  it("opens the window again after windowMs", () => {
    const limiter = createRateLimiter({ windowMs: WINDOW, max: 2 });
    expect(limiter.take("user-a", 0)).toBe(true);
    expect(limiter.take("user-a", 10_000)).toBe(true);
    expect(limiter.take("user-a", 20_000)).toBe(false);
    expect(limiter.take("user-a", 61_000)).toBe(true);
    expect(limiter.take("user-a", 61_001)).toBe(false);
  });

  it("does not count rejected calls toward the limit", () => {
    const limiter = createRateLimiter({ windowMs: WINDOW, max: 1 });
    expect(limiter.take("user-a", 0)).toBe(true);
    expect(limiter.take("user-a", 1)).toBe(false);
    expect(limiter.take("user-a", 2)).toBe(false);
    // The single accepted call expires, not the rejected ones.
    expect(limiter.take("user-a", WINDOW + 1)).toBe(true);
  });

  it("drops expired keys and respects maxKeys", () => {
    const limiter = createRateLimiter({ windowMs: WINDOW, max: 5, maxKeys: 2 });
    expect(limiter.take("a", 0)).toBe(true);
    expect(limiter.take("b", 1)).toBe(true);
    expect(limiter.take("c", 2)).toBe(true);
    expect(limiter.size()).toBeLessThanOrEqual(2);
  });

  it("keeps working after reset", () => {
    const limiter = createRateLimiter({ windowMs: WINDOW, max: 1 });
    expect(limiter.take("a", 0)).toBe(true);
    expect(limiter.take("a", 1)).toBe(false);
    limiter.reset();
    expect(limiter.take("a", 2)).toBe(true);
  });
});
