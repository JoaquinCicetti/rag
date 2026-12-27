import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { createTwoFactor } from "../src/api/twoFactor.ts";

// RFC 6238, appendix B: the key "12345678901234567890" and the last six digits of its SHA-1 codes.
const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const CODE_TIME = "2005-03-18T01:58:29Z";
const TWO_STEPS_LATER = "2005-03-18T01:59:29Z";
const CODE = "081804";
const NEXT_CODE = "050471";

describe("two-factor codes", () => {
  beforeEach(() => {
    setSystemTime(new Date(CODE_TIME));
  });

  afterEach(() => {
    setSystemTime();
  });

  test.each([
    ["1970-01-01T00:00:59Z", "287082"],
    ["2005-03-18T01:58:29Z", "081804"],
    ["2009-02-13T23:31:30Z", "005924"],
    ["2033-05-18T03:33:20Z", "279037"],
    ["2603-10-11T11:33:20Z", "353130"],
  ])("at %s it accepts the code of the RFC", (time, code) => {
    setSystemTime(new Date(time));
    expect(createTwoFactor(SECRET).accepts(code)).toBe(true);
  });

  test("a code works once", () => {
    const twoFactor = createTwoFactor(SECRET);
    expect(twoFactor.accepts(CODE)).toBe(true);
    expect(twoFactor.accepts(CODE)).toBe(false);
  });

  test("the next code works for a phone that runs ahead", () => {
    expect(createTwoFactor(SECRET).accepts(NEXT_CODE)).toBe(true);
  });

  test("a code older than the last one used is refused", () => {
    const twoFactor = createTwoFactor(SECRET);
    twoFactor.accepts(NEXT_CODE);
    expect(twoFactor.accepts(CODE)).toBe(false);
  });

  test("a code stops working two steps later", () => {
    setSystemTime(new Date(TWO_STEPS_LATER));
    expect(createTwoFactor(SECRET).accepts(CODE)).toBe(false);
  });

  test("a missing, short or wrong code is refused", () => {
    const twoFactor = createTwoFactor(SECRET);
    const answers = [undefined, null, 81804, "", "81804", "000000"].map(twoFactor.accepts);
    expect(answers).toEqual([false, false, false, false, false, false]);
  });

  test("with no secret it is off and asks for nothing", () => {
    const twoFactor = createTwoFactor("");
    expect(twoFactor.enabled).toBe(false);
    expect(twoFactor.accepts(undefined)).toBe(true);
  });

  test("the server refuses to start with a secret an app could not read", () => {
    expect(() => createTwoFactor("not base32")).toThrow("ADMIN_TOTP_SECRET");
  });
});
