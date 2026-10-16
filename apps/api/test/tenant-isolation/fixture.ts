import { randomBytes } from "node:crypto";
import { adminAddMember, createTestOrg, createTestUser } from "@atlas/testing";
import type { TestOrg, TestUser } from "@atlas/testing";
import { expect } from "vitest";

/**
 * Two tenants, built with real signed-in users (publishable key + JWT, no API in the path):
 * org A (owner `a`, admin, manager) and org B (owner `b`). Everything below runs through
 * PostgREST, so RLS and grants are the only thing standing between B and A's data.
 */
export interface Tenants {
  a: TestUser;
  adminA: TestUser;
  managerA: TestUser;
  b: TestUser;
  orgA: TestOrg;
  orgB: TestOrg;
}

export async function createTenants(): Promise<Tenants> {
  const [a, adminA, managerA, b] = await Promise.all([
    createTestUser({ displayName: "Tenant A Owner" }),
    createTestUser({ displayName: "Tenant A Admin" }),
    createTestUser({ displayName: "Tenant A Manager" }),
    createTestUser({ displayName: "Tenant B Owner" }),
  ]);
  const [orgA, orgB] = await Promise.all([
    createTestOrg(a, { name: "Tenant A" }),
    createTestOrg(b, { name: "Tenant B" }),
  ]);
  await adminAddMember(orgA.id, adminA.id, "ADMIN");
  await adminAddMember(orgA.id, managerA.id, "MANAGER");
  return { a, adminA, managerA, b, orgA, orgB };
}

/** 64 lowercase hex characters, the shape `create_invitation` accepts for a token hash. */
export function randomTokenHash(): string {
  return randomBytes(32).toString("hex");
}

interface PostgrestFailure {
  error: { code: string; message: string } | null;
}

/** Asserts a PostgREST call failed with exactly this SQLSTATE. "No error" is never isolation. */
export function expectPgError(result: PostgrestFailure, code: string): void {
  expect(result.error, "expected an error").not.toBeNull();
  expect(result.error?.code).toBe(code);
}

/** Asserts an RPC raised this stable domain code (`raise exception 'CODE' using errcode='P0001'`). */
export function expectDomainError(result: PostgrestFailure, domainCode: string): void {
  expectPgError(result, "P0001");
  expect(result.error?.message).toBe(domainCode);
}

export const PERMISSION_DENIED = "42501";
