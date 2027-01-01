import { describe, expect, it } from "vitest";
import type { KeyIdentity, PersonIdentity } from "../../cursor/identity";
import { portfolioOwner } from "./portfolioOwner";

const person = {
  verified: true,
  simulated: false,
  token: "",
  sub: "user:42",
  email: "",
  emailVerified: false,
  name: "Owner",
  idp: { provider: "cursor", sub: "42" },
  stage: "production",
  expiresAt: new Date(),
  claims: {},
  kind: "person",
  userId: 42,
  appVisibility: "private",
} as PersonIdentity;

const personalKey = {
  ...person,
  kind: "key",
  email: "",
  emailVerified: false,
  name: "Owner key",
  ownerUserId: 42,
  sub: "key:abc",
} as KeyIdentity;

const teamBot = {
  ...person,
  kind: "key",
  email: "",
  emailVerified: false,
  name: "Desk bot",
  ownerTeamId: 9,
  sub: "bot:desk",
} as KeyIdentity;

describe("portfolioOwner", () => {
  it("keeps a person's portfolios on their viewer id", () => {
    expect(portfolioOwner(person)).toBe("user:42");
  });

  it("lets the owner's personal key use the owner's list", () => {
    expect(portfolioOwner(personalKey)).toBe("user:42");
  });

  it("keeps a team bot on its own viewer id", () => {
    expect(portfolioOwner(teamBot)).toBe("bot:desk");
  });

  it("keeps preview saves out of production data", () => {
    expect(portfolioOwner({ ...person, stage: "preview" })).toBe("user:42:preview");
  });
});
