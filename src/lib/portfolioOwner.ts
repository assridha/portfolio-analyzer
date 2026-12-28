import type { VerifiedIdentity } from "../../cursor/identity";

/** Portfolio rows belong to the signed-in person. The owner's personal API key shares that same list. */
export function portfolioOwner(identity: VerifiedIdentity): string {
  const base =
    identity.kind === "key" && identity.ownerUserId !== undefined
      ? `user:${identity.ownerUserId}`
      : identity.sub;
  return identity.stage === "preview" ? `${base}:preview` : base;
}
