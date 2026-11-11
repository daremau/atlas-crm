import { randomUUID } from "node:crypto";
import { cleanupTestUsers, createAnonClient, getAdminClient } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenants } from "./fixture.js";
import type { Tenants } from "./fixture.js";

/**
 * CRM-039 storage boundary, exercised through the real Storage API with publishable-key clients
 * carrying real user JWTs — the same path the API will use in CRM-040. `storage.objects` RLS is the
 * only thing standing between org B and org A's import files; every denial is paired with a
 * positive control, and uploads are checked to be absent afterwards.
 */
const BUCKET = "crm-imports";
const CSV = "first_name,email\nAda,ada@example.com\n";
const importId = randomUUID();

let t: Tenants;
let objectA: string;
let objectB: string;
const uploaded: string[] = [];

function bucket(user: TestUser) {
  return user.client.storage.from(BUCKET);
}

async function folderNames(orgId: string, user: TestUser): Promise<string[]> {
  const { data, error } = await bucket(user).list(`${orgId}/imports/${importId}`);
  expect(error).toBeNull();
  return (data ?? []).map((entry) => entry.name).sort();
}

beforeAll(async () => {
  t = await createTenants();
  objectA = `${t.orgA.id}/imports/${importId}/contacts.csv`;
  objectB = `${t.orgB.id}/imports/${importId}/contacts.csv`;
  const a = await bucket(t.a).upload(objectA, CSV, { contentType: "text/csv" });
  if (a.error) throw new Error(`fixture upload A failed: ${a.error.message}`);
  uploaded.push(objectA);
  const b = await bucket(t.b).upload(objectB, CSV, { contentType: "text/csv" });
  if (b.error) throw new Error(`fixture upload B failed: ${b.error.message}`);
  uploaded.push(objectB);
});

afterAll(async () => {
  if (uploaded.length > 0) {
    const { error } = await getAdminClient().storage.from(BUCKET).remove(uploaded);
    if (error) throw new Error(`cleanup of storage objects failed: ${error.message}`);
  }
  await cleanupTestUsers();
});

describe("crm-imports storage: tenant isolation through the Storage API", () => {
  it("positive control: a member lists, downloads and signs their own import", async () => {
    expect(await folderNames(t.orgA.id, t.a)).toEqual(["contacts.csv"]);

    const download = await bucket(t.a).download(objectA);
    expect(download.error).toBeNull();
    expect(await download.data?.text()).toBe(CSV);

    const signed = await bucket(t.a).createSignedUrl(objectA, 60);
    expect(signed.error).toBeNull();
    expect(signed.data?.signedUrl).toContain(`/storage/v1/object/sign/${BUCKET}/`);
  });

  it("an outsider cannot download or sign a URL for another organization's import", async () => {
    const download = await bucket(t.b).download(objectA);
    expect(download.error?.statusCode).toBe("404");
    expect(download.data).toBeNull();

    const signed = await bucket(t.b).createSignedUrl(objectA, 60);
    expect(signed.error?.statusCode).toBe("404");
    expect(signed.data).toBeNull();
  });

  it("an outsider lists an empty folder for another organization", async () => {
    const listed = await bucket(t.b).list(`${t.orgA.id}/imports`);
    expect(listed.error).toBeNull();
    expect(listed.data).toEqual([]);
  });

  it("an outsider cannot upload into another organization's folder, and nothing appears there", async () => {
    const planted = `${t.orgA.id}/imports/${importId}/planted.csv`;
    const res = await bucket(t.b).upload(planted, "id,name\n1,Planted\n", {
      contentType: "text/csv",
    });
    expect(res.error?.statusCode).toBe("403");
    expect(res.error?.message).toBe("new row violates row-level security policy");
    expect(res.data).toBeNull();

    // Neither through the same folder as A's file, nor at the organization root.
    const root = await bucket(t.b).upload(`${t.orgA.id}/planted.csv`, "x", {
      contentType: "text/csv",
    });
    expect(root.error?.statusCode).toBe("403");

    expect(await folderNames(t.orgA.id, t.a)).toEqual(["contacts.csv"]);
  });

  it("a member of A cannot upload into B's folder either (symmetry)", async () => {
    const res = await bucket(t.a).upload(`${t.orgB.id}/imports/${importId}/planted.csv`, "x", {
      contentType: "text/csv",
    });
    expect(res.error?.statusCode).toBe("403");
    expect(await folderNames(t.orgB.id, t.b)).toEqual(["contacts.csv"]);
  });

  it("an outsider cannot overwrite, and the original bytes survive", async () => {
    // RLS denies before the uniqueness check, so an outsider learns nothing about the object.
    const plain = await bucket(t.b).upload(objectA, "id,name\n9,Overwrite\n", {
      contentType: "text/csv",
    });
    expect(plain.error?.statusCode).toBe("403");

    const upsert = await bucket(t.b).upload(objectA, "id,name\n9,Overwrite\n", {
      contentType: "text/csv",
      upsert: true,
    });
    expect(upsert.error?.statusCode).toBe("403");

    const download = await bucket(t.a).download(objectA);
    expect(download.error).toBeNull();
    expect(await download.data?.text()).toBe(CSV);
  });

  it("objects are immutable even for the owner, and deletes are silent no-ops", async () => {
    const plain = await bucket(t.a).upload(objectA, "id,name\n9,Overwrite\n", {
      contentType: "text/csv",
    });
    expect(plain.error?.statusCode).toBe("409");

    const upsert = await bucket(t.a).upload(objectA, "id,name\n9,Overwrite\n", {
      contentType: "text/csv",
      upsert: true,
    });
    expect(upsert.error?.statusCode).toBe("403");

    const update = await bucket(t.a).update(objectA, "id,name\n9,Overwrite\n", {
      contentType: "text/csv",
    });
    expect(update.error?.statusCode).toBe("403");

    // `remove` answers success with an empty list even for the owner: RLS filters the delete
    // set to zero rows, so assert the object is intact instead of trusting the response.
    const removed = await bucket(t.a).remove([objectA]);
    expect(removed.error).toBeNull();
    expect(removed.data).toEqual([]);
    const download = await bucket(t.a).download(objectA);
    expect(download.error).toBeNull();
    expect(await download.data?.text()).toBe(CSV);
    expect(await folderNames(t.orgA.id, t.a)).toEqual(["contacts.csv"]);
  });

  it("an outsider cannot delete another organization's objects", async () => {
    const removed = await bucket(t.b).remove([objectA]);
    expect(removed.error).toBeNull();
    expect(removed.data).toEqual([]);
    const download = await bucket(t.a).download(objectA);
    expect(download.error).toBeNull();
    expect(await download.data?.text()).toBe(CSV);
  });

  it("path traversal stays contained in the uploader's prefix", async () => {
    // Whatever the server does with these names, neither victim prefix changes and neither
    // victim can fetch the other's dotted object. Strays are removed before the next exact
    // folder assertion, since a name starting with the listed prefix may surface there.
    const traversal = `${t.orgB.id}/imports/${importId}/../../${t.orgA.id}/imports/${importId}/evil.csv`;
    await bucket(t.b).upload(traversal, "id,name\n9,Evil\n", {
      contentType: "text/csv",
    });
    expect(await folderNames(t.orgA.id, t.a)).toEqual(["contacts.csv"]);
    const victimFetch = await bucket(t.a).download(traversal);
    expect(victimFetch.error).not.toBeNull();
    expect(victimFetch.data).toBeNull();
    await getAdminClient().storage.from("crm-imports").remove([traversal]);

    const reverse = `${t.orgA.id}/imports/${importId}/../../${t.orgB.id}/imports/${importId}/evil.csv`;
    await bucket(t.a).upload(reverse, "id,name\n9,Evil\n", {
      contentType: "text/csv",
    });
    expect(await folderNames(t.orgB.id, t.b)).toEqual(["contacts.csv"]);
    const reverseFetch = await bucket(t.b).download(reverse);
    expect(reverseFetch.error).not.toBeNull();
    expect(reverseFetch.data).toBeNull();
    await getAdminClient().storage.from("crm-imports").remove([reverse]);

    expect(await folderNames(t.orgA.id, t.a)).toEqual(["contacts.csv"]);
    expect(await folderNames(t.orgB.id, t.b)).toEqual(["contacts.csv"]);
  });

  it("signed URLs are bearer-scoped to the exact object", async () => {
    const signed = await bucket(t.a).createSignedUrl(objectA, 60);
    expect(signed.error).toBeNull();
    const url = signed.data?.signedUrl ?? "";
    expect(url).toContain(`/storage/v1/object/sign/${BUCKET}/`);

    // Anyone holding the URL downloads the exact bytes: that is what signed URLs are for.
    const fetched = await fetch(url);
    expect(fetched.status).toBe(200);
    expect(await fetched.text()).toBe(CSV);

    // The signature does not transfer to another path.
    const swapped = url.replace("contacts.csv", "other.csv");
    expect(swapped).not.toBe(url);
    expect((await fetch(swapped)).ok).toBe(false);
  });

  it("an unauthenticated caller cannot upload, download or sign", async () => {
    const anon = createAnonClient().storage.from(BUCKET);

    const upload = await anon.upload(`${t.orgA.id}/imports/${importId}/anon.csv`, "x", {
      contentType: "text/csv",
    });
    expect(upload.error?.statusCode).toBe("403");

    const download = await anon.download(objectA);
    expect(download.error?.statusCode).toBe("404");

    const signed = await anon.createSignedUrl(objectA, 60);
    expect(signed.error?.statusCode).toBe("404");
  });

  it("a public URL does not serve a private bucket", async () => {
    const anon = createAnonClient();
    const { data } = anon.storage.from(BUCKET).getPublicUrl(objectA);
    const res = await fetch(data.publicUrl);
    expect(res.ok).toBe(false);
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("refuses a file outside the bucket's MIME allow-list", async () => {
    const res = await bucket(t.a).upload(`${t.orgA.id}/imports/${importId}/payload.exe`, "MZ", {
      contentType: "application/x-msdownload",
    });
    expect(res.error?.statusCode).toBe("415");
    expect(res.error?.message).toBe("mime type application/x-msdownload is not supported");
  });

  it("denies a malformed tenant segment instead of raising a cast error", async () => {
    const res = await bucket(t.a).upload("not-a-uuid/imports/x/contacts.csv", CSV, {
      contentType: "text/csv",
    });
    expect(res.error?.statusCode).toBe("403");
    expect(res.error?.message).toBe("new row violates row-level security policy");
  });

  it("positive control: B's own folder is untouched by A's attempts", async () => {
    expect(await folderNames(t.orgB.id, t.b)).toEqual(["contacts.csv"]);
    const download = await bucket(t.b).download(objectB);
    expect(download.error).toBeNull();
  });
});
