import type { Server } from "node:http";
import { Test } from "@nestjs/testing";
import { vi } from "vitest";
import type { Mock } from "vitest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import type { CryptoKey, JWTPayload, JWTVerifyGetKey } from "jose";
import type { ApiConfig } from "@atlas/config";
import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/app.setup.js";
import { JWKS } from "../../src/auth/auth.tokens.js";
import { CompaniesRepository } from "../../src/companies/companies.repository.js";
import { ContactsRepository } from "../../src/contacts/contacts.repository.js";
import { DealsRepository } from "../../src/deals/deals.repository.js";
import { ProfilesRepository } from "../../src/me/profiles.repository.js";
import { InvitationsRepository } from "../../src/invitations/invitations.repository.js";
import { MembersRepository } from "../../src/members/members.repository.js";
import { MembershipRepository } from "../../src/organizations/membership/membership.repository.js";
import { OrganizationsRepository } from "../../src/organizations/organizations.repository.js";
import { AuditRepository } from "../../src/audit/audit.repository.js";
import { DashboardRepository } from "../../src/dashboard/dashboard.repository.js";
import { SearchRepository } from "../../src/search/search.repository.js";
import { TasksRepository } from "../../src/tasks/tasks.repository.js";

export const TEST_SUPABASE_URL = "http://127.0.0.1:54321";
export const TEST_ISSUER = `${TEST_SUPABASE_URL}/auth/v1`;

export const testConfig: ApiConfig = {
  nodeEnv: "test",
  port: 0,
  logLevel: "debug",
  webOrigin: "http://localhost:3000",
  redisUrl: "redis://localhost:6379",
  supabase: {
    url: TEST_SUPABASE_URL,
    publishableKey: "test-publishable-key",
    serviceRoleKey: "test-service-role-key",
  },
};

export interface TestKeys {
  privateKey: CryptoKey;
  jwks: ReturnType<typeof createLocalJWKSet>;
}

export async function createTestKeys(): Promise<TestKeys> {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "ES256", use: "sig" };
  return { privateKey, jwks: createLocalJWKSet({ keys: [jwk] }) };
}

export const TEST_USER_ID = "5b1f7f0e-6a55-4d0a-9d4b-6f0a5d6f3b11";

export interface MintOptions {
  claims?: JWTPayload;
  issuer?: string;
  audience?: string;
  expiresIn?: string | number;
  subject?: string | null;
}

/** Signs an ES256 token the way local Supabase does. Overrides let tests build bad tokens. */
export async function mintToken(key: CryptoKey, options: MintOptions = {}): Promise<string> {
  const jwt = new SignJWT({ role: "authenticated", email: "user@example.com", ...options.claims })
    .setProtectedHeader({ alg: "ES256", kid: "test-key" })
    .setIssuedAt()
    .setIssuer(options.issuer ?? TEST_ISSUER)
    .setAudience(options.audience ?? "authenticated")
    .setExpirationTime(options.expiresIn ?? "5m");
  if (options.subject !== null) {
    jwt.setSubject(options.subject ?? TEST_USER_ID);
  }
  return jwt.sign(key);
}

export class LogCapture {
  private readonly chunks: string[] = [];
  readonly destination = {
    write: (chunk: string): void => {
      this.chunks.push(chunk);
    },
  };
  clear(): void {
    this.chunks.length = 0;
  }
  text(): string {
    return this.chunks.join("");
  }
  lines(): Record<string, unknown>[] {
    return this.chunks
      .flatMap((chunk) => chunk.split("\n"))
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }
}

export interface TestApp {
  app: NestExpressApplication;
  keys: TestKeys;
  logs: LogCapture;
  /** Stubbed repository: change its behaviour per test with `mockResolvedValue` etc. */
  /** Replace the JWKS key resolver, e.g. to simulate an outage. Reset with `setJwks(keys.jwks)`. */
  setJwks: (getKey: JWTVerifyGetKey) => void;
  findProfile: Mock<ProfilesRepository["findById"]>;
  /** Stubbed organizations repository methods (default: empty results). */
  orgs: {
    listForUser: Mock<OrganizationsRepository["listForUser"]>;
    findForUser: Mock<OrganizationsRepository["findForUser"]>;
    create: Mock<OrganizationsRepository["create"]>;
  };
  /** Stubbed membership lookup used by `OrganizationMembershipGuard` (default: OWNER). */
  membership: { findRole: Mock<MembershipRepository["findRole"]> };
  /** Stubbed members repository (default: empty results). */
  members: {
    list: Mock<MembersRepository["list"]>;
    find: Mock<MembersRepository["find"]>;
    changeRole: Mock<MembersRepository["changeRole"]>;
    remove: Mock<MembersRepository["remove"]>;
  };
  /** Stubbed companies repository (default: empty results). */
  companies: {
    list: Mock<CompaniesRepository["list"]>;
    findById: Mock<CompaniesRepository["findById"]>;
    create: Mock<CompaniesRepository["create"]>;
    update: Mock<CompaniesRepository["update"]>;
  };
  /** Stubbed contacts repository (default: empty results). */
  contacts: {
    list: Mock<ContactsRepository["list"]>;
    findById: Mock<ContactsRepository["findById"]>;
    create: Mock<ContactsRepository["create"]>;
    update: Mock<ContactsRepository["update"]>;
  };
  /** Stubbed deals repository (default: empty results; placement resolves to fixed ids). */
  deals: {
    list: Mock<DealsRepository["list"]>;
    findById: Mock<DealsRepository["findById"]>;
    resolvePlacement: Mock<DealsRepository["resolvePlacement"]>;
    create: Mock<DealsRepository["create"]>;
    update: Mock<DealsRepository["update"]>;
    moveToStage: Mock<DealsRepository["moveToStage"]>;
  };
  /** Stubbed tasks repository (default: empty results). */
  tasks: {
    list: Mock<TasksRepository["list"]>;
    findById: Mock<TasksRepository["findById"]>;
    create: Mock<TasksRepository["create"]>;
    update: Mock<TasksRepository["update"]>;
    changeStatus: Mock<TasksRepository["changeStatus"]>;
  };
  /** Stubbed audit repository (default: empty page). */
  audit: {
    list: Mock<AuditRepository["list"]>;
  };
  /** Stubbed dashboard repository (default: rejected, stub per test). */
  dashboard: {
    get: Mock<DashboardRepository["get"]>;
  };
  /** Stubbed global-search repository (default: empty groups). */
  search: {
    searchCompanies: Mock<SearchRepository["searchCompanies"]>;
    searchContacts: Mock<SearchRepository["searchContacts"]>;
    searchDeals: Mock<SearchRepository["searchDeals"]>;
  };
  /** Stubbed invitations repository (default: empty results). */
  invitations: {
    create: Mock<InvitationsRepository["create"]>;
    listPending: Mock<InvitationsRepository["listPending"]>;
    revoke: Mock<InvitationsRepository["revoke"]>;
    preview: Mock<InvitationsRepository["preview"]>;
    accept: Mock<InvitationsRepository["accept"]>;
  };
}

/**
 * Boots the real `AppModule` in-process with a local JWKS and a stubbed profiles repository.
 *
 * Create at most ONE app per test file: nestjs-pino keeps a process-wide pino-http instance, so a
 * second app in the same module registry would log into the first app's stream.
 */
export async function createTestApp(): Promise<TestApp> {
  const keys = await createTestKeys();
  const logs = new LogCapture();
  const findProfile = vi.fn<ProfilesRepository["findById"]>(() =>
    Promise.resolve({ id: TEST_USER_ID, displayName: "Test User", avatarUrl: null }),
  );
  const orgs = {
    listForUser: vi.fn<OrganizationsRepository["listForUser"]>(() => Promise.resolve([])),
    findForUser: vi.fn<OrganizationsRepository["findForUser"]>(() => Promise.resolve(null)),
    create: vi.fn<OrganizationsRepository["create"]>(() =>
      Promise.reject(new Error("create not stubbed")),
    ),
  };
  const membership = {
    findRole: vi.fn<MembershipRepository["findRole"]>(() => Promise.resolve("OWNER")),
  };
  const members = {
    list: vi.fn<MembersRepository["list"]>(() => Promise.resolve([])),
    find: vi.fn<MembersRepository["find"]>(() => Promise.resolve(null)),
    changeRole: vi.fn<MembersRepository["changeRole"]>(() => Promise.resolve()),
    remove: vi.fn<MembersRepository["remove"]>(() => Promise.resolve()),
  };
  const invitations = {
    create: vi.fn<InvitationsRepository["create"]>(() =>
      Promise.reject(new Error("create not stubbed")),
    ),
    listPending: vi.fn<InvitationsRepository["listPending"]>(() => Promise.resolve([])),
    revoke: vi.fn<InvitationsRepository["revoke"]>(() => Promise.resolve()),
    preview: vi.fn<InvitationsRepository["preview"]>(() => Promise.resolve(null)),
    accept: vi.fn<InvitationsRepository["accept"]>(() =>
      Promise.reject(new Error("accept not stubbed")),
    ),
  };
  const contacts = {
    list: vi.fn<ContactsRepository["list"]>(() => Promise.resolve([])),
    findById: vi.fn<ContactsRepository["findById"]>(() => Promise.resolve(null)),
    create: vi.fn<ContactsRepository["create"]>(() =>
      Promise.reject(new Error("create not stubbed")),
    ),
    update: vi.fn<ContactsRepository["update"]>(() =>
      Promise.reject(new Error("update not stubbed")),
    ),
  };
  const deals = {
    list: vi.fn<DealsRepository["list"]>(() => Promise.resolve([])),
    findById: vi.fn<DealsRepository["findById"]>(() => Promise.resolve(null)),
    resolvePlacement: vi.fn<DealsRepository["resolvePlacement"]>(() =>
      Promise.resolve({
        pipelineId: "11111111-1111-4111-8111-111111111111",
        stageId: "22222222-2222-4222-8222-222222222222",
      }),
    ),
    create: vi.fn<DealsRepository["create"]>(() => Promise.reject(new Error("create not stubbed"))),
    update: vi.fn<DealsRepository["update"]>(() => Promise.reject(new Error("update not stubbed"))),
    moveToStage: vi.fn<DealsRepository["moveToStage"]>(() =>
      Promise.reject(new Error("moveToStage not stubbed")),
    ),
  };
  const tasks = {
    list: vi.fn<TasksRepository["list"]>(() => Promise.resolve([])),
    findById: vi.fn<TasksRepository["findById"]>(() => Promise.resolve(null)),
    create: vi.fn<TasksRepository["create"]>(() => Promise.reject(new Error("create not stubbed"))),
    update: vi.fn<TasksRepository["update"]>(() => Promise.reject(new Error("update not stubbed"))),
    changeStatus: vi.fn<TasksRepository["changeStatus"]>(() =>
      Promise.reject(new Error("changeStatus not stubbed")),
    ),
  };
  const companies = {
    list: vi.fn<CompaniesRepository["list"]>(() => Promise.resolve([])),
    findById: vi.fn<CompaniesRepository["findById"]>(() => Promise.resolve(null)),
    create: vi.fn<CompaniesRepository["create"]>(() =>
      Promise.reject(new Error("create not stubbed")),
    ),
    update: vi.fn<CompaniesRepository["update"]>(() =>
      Promise.reject(new Error("update not stubbed")),
    ),
  };
  const audit = {
    list: vi.fn<AuditRepository["list"]>(() => Promise.resolve([])),
  };
  const dashboard = {
    get: vi.fn<DashboardRepository["get"]>(() => Promise.reject(new Error("get not stubbed"))),
  };
  const search = {
    searchCompanies: vi.fn<SearchRepository["searchCompanies"]>(() => Promise.resolve([])),
    searchContacts: vi.fn<SearchRepository["searchContacts"]>(() => Promise.resolve([])),
    searchDeals: vi.fn<SearchRepository["searchDeals"]>(() => Promise.resolve([])),
  };
  let current: JWTVerifyGetKey = keys.jwks;
  const jwksProxy: JWTVerifyGetKey = (header, token) => current(header, token);
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(testConfig, { logDestination: logs.destination })],
  })
    .overrideProvider(JWKS)
    .useValue(jwksProxy)
    .overrideProvider(ProfilesRepository)
    .useValue({ findById: findProfile })
    .overrideProvider(OrganizationsRepository)
    .useValue(orgs)
    .overrideProvider(MembershipRepository)
    .useValue(membership)
    .overrideProvider(MembersRepository)
    .useValue(members)
    .overrideProvider(InvitationsRepository)
    .useValue(invitations)
    .overrideProvider(CompaniesRepository)
    .useValue(companies)
    .overrideProvider(ContactsRepository)
    .useValue(contacts)
    .overrideProvider(DealsRepository)
    .useValue(deals)
    .overrideProvider(TasksRepository)
    .useValue(tasks)
    .overrideProvider(AuditRepository)
    .useValue(audit)
    .overrideProvider(DashboardRepository)
    .useValue(dashboard)
    .overrideProvider(SearchRepository)
    .useValue(search)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  return {
    app,
    keys,
    logs,
    findProfile,
    orgs,
    membership,
    members,
    companies,
    contacts,
    deals,
    tasks,
    audit,
    dashboard,
    search,
    invitations,
    setJwks: (getKey) => {
      current = getKey;
    },
  };
}

export function httpServer(app: NestExpressApplication): Server {
  return app.getHttpServer();
}
