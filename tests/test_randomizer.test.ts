import { describe, expect, it } from "vitest";
import Randomizer from "../src/randomizer";

describe("randomizer", () => {
  it("should use every bit of the hash", async () => {
    // SHA-256 of "seedvalue"
    const expected = BigInt("0x79c0886e7233a99837bd4b168982ed391361f4bdfd8955ac2d92a9c64755df2e");

    expect(await new Randomizer("seed").toInt("value")).toEqual(expected);
  });

  it("should be able to return every number of a range", async () => {
    const randomizer = new Randomizer("seed");
    const numbers = new Set<number>();

    for (let i = 0; i < 1000; i++) {
      const [number] = await randomizer.getIntsFromRanges(`value${i}`, 36);
      numbers.add(number);
    }

    expect(numbers.size).toBe(36);
  });
});
