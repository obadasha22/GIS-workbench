import { describe, expect, it } from "vitest";
import { authErrorCode, safeNext } from "./auth";

describe("safeNext", () => {
  it("keeps a path on this site", () => {
    expect(safeNext("/admin/requests?x=1")).toBe("/admin/requests?x=1");
    expect(safeNext("/invite/abc")).toBe("/invite/abc");
  });

  it("drops anything a browser would read as another site", () => {
    for (const next of ["//evil.example", "/\\evil.example", "https://evil.example", "evil", ""])
      expect(safeNext(next)).toBeNull();
    expect(safeNext(null)).toBeNull();
  });
});

describe("authErrorCode", () => {
  it("keeps the SDK's own codes", () => {
    expect(
      authErrorCode({ code: "invalid_credentials", message: "Invalid email or password" }),
    ).toBe("invalid_credentials");
    expect(authErrorCode({ code: "email_not_confirmed" })).toBe("email_not_confirmed");
  });

  it("reads the message of the codes the SDK folds together", () => {
    const folded = (message: string) => authErrorCode({ code: "validation_failed", message });
    expect(folded("Invalid OTP")).toBe("invalid_otp");
    expect(folded("OTP expired")).toBe("otp_expired");
    expect(folded("Too many attempts")).toBe("too_many_attempts");
    expect(folded("User already exists. Use another email.")).toBe("user_already_exists");
    expect(authErrorCode({ code: "feature_not_supported", message: "Invalid origin" })).toBe(
      "invalid_origin",
    );
    expect(folded("Something else")).toBe("validation_failed");
  });

  it("calls anything without a code a failure", () => {
    expect(authErrorCode(new TypeError("Failed to fetch"))).toBe("failed");
    expect(authErrorCode(null)).toBe("failed");
  });
});
