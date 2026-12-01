import assert from "node:assert/strict";
import fs from "node:fs";

const CHAT_URL = "https://chat.city-science-academy-digital-campus.workers.dev";
const ADMIN_TOKEN = fs.readFileSync(".production_admin_token", "utf8").trim();
const adminHeaders = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${ADMIN_TOKEN}`,
};

function makeFakeWebP(size = 128) {
  const buf = new Uint8Array(size);
  buf.set([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0);
  return buf;
}
function makeFakeMp4(size = 256) {
  const buf = new Uint8Array(size);
  buf.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32], 0);
  for (let i = 12; i < buf.length; i++) buf[i] = i % 256;
  return buf;
}
function makeFakePdf() {
  return new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF");
}

async function provisionAndLogin(bizId, email) {
  const pw = `R2Verify!${Date.now()}#`;
  const provRes = await fetch(`${CHAT_URL}/api/admin/businesses/${bizId}/crm-users`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      email,
      displayName: "R2 QA Admin",
      password: pw,
      role: "business_admin",
    }),
  });
  assert.equal(provRes.status, 201, `Provision failed: ${provRes.status}`);

  const loginRes = await fetch(`${CHAT_URL}/api/crm/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: pw }),
  });
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers.get("set-cookie").match(/crm_session=([^;]+)/)[0];
  const loginJson = await loginRes.json();
  return { cookie, csrf: loginJson.csrfToken };
}

async function main() {
  console.log(`=== Live Production R2 Media Integration Verification (${CHAT_URL}) ===`);

  const listRes = await fetch(`${CHAT_URL}/api/admin/businesses`, { headers: adminHeaders });
  assert.equal(listRes.status, 200);
  const businesses = await listRes.json();
  const tenantA = businesses.find((b) => b.slug === "qa-prod-crm-a-mx1kwhba");
  const tenantB = businesses.find((b) => b.slug === "qa-prod-crm-b-mx1kwhba");
  assert.ok(tenantA && tenantB, "Expected existing QA tenants A and B in production");

  const ts = Date.now();
  const authA = await provisionAndLogin(tenantA.id, `r2qa.a.${ts}@verify.local`);
  const authB = await provisionAndLogin(tenantB.id, `r2qa.b.${ts}@verify.local`);

  // 1. Verify R2 is enabled and Resource Governor quotas match spec
  const usageBeforeRes = await fetch(`${CHAT_URL}/api/crm/media/usage`, {
    headers: { Cookie: authA.cookie },
  });
  assert.equal(usageBeforeRes.status, 200);
  const usageBefore = await usageBeforeRes.json();
  assert.equal(usageBefore.r2Enabled, true, "Expected r2Enabled: true in production");
  assert.equal(usageBefore.maxBytes, 800 * 1024 * 1024);
  assert.equal(usageBefore.accountMaxBytes, 8 * 1024 * 1024 * 1024);
  assert.equal(usageBefore.maxClassAOpsMonth, 500_000);
  assert.equal(usageBefore.maxClassBOpsMonth, 5_000_000);
  console.log(`✔ R2 active in production (usedBytes before: ${usageBefore.usedBytes}, remaining: ${usageBefore.remainingBytes})`);

  // 2. Create QA Property
  const propRes = await fetch(`${CHAT_URL}/api/crm/properties`, {
    method: "POST",
    headers: {
      Cookie: authA.cookie,
      "Content-Type": "application/json",
      "X-CRM-CSRF": authA.csrf,
    },
    body: JSON.stringify({
      name: "Mukesh Ambani Luxury Residence",
      aliases: ["Ambani house", "Ambani mansion", "Antilia"],
      keywords: ["luxury mansion", "Mumbai", "residence"],
      description: "QA fixture listing for live R2 verification.",
      location: "Mumbai",
      propertyType: "mansion",
    }),
  });
  assert.equal(propRes.status, 201);
  const { property } = await propRes.json();
  let createdPropId = property.id;

  try {
    // 3. Upload WebP Image, MP4 Video, and PDF Document directly to R2
    const webpBytes = makeFakeWebP(128);
    const mp4Bytes = makeFakeMp4(256);
    const pdfBytes = makeFakePdf();
    const expectedTotalBytes = webpBytes.byteLength + mp4Bytes.byteLength + pdfBytes.byteLength;

    const uploadFile = async (name, type, bytes, mediaType) => {
      const fd = new FormData();
      fd.append("file", new File([bytes], name, { type }));
      fd.append("mediaType", mediaType);
      const r = await fetch(`${CHAT_URL}/api/crm/properties/${property.id}/media/upload`, {
        method: "POST",
        headers: { Cookie: authA.cookie, "X-CRM-CSRF": authA.csrf },
        body: fd,
      });
      assert.equal(r.status, 201, `Upload failed for ${name}: ${r.status}`);
      return (await r.json()).media;
    };

    const imgMedia = await uploadFile("exterior_front.webp", "image/webp", webpBytes, "image");
    const vidMedia = await uploadFile("property_tour.mp4", "video/mp4", mp4Bytes, "video");
    const pdfMedia = await uploadFile("brochure.pdf", "application/pdf", pdfBytes, "brochure");
    console.log(`✔ Uploaded WebP (${imgMedia.id}), MP4 (${vidMedia.id}), PDF (${pdfMedia.id}) to R2`);

    // 4. Verify quota accounting incremented
    const usageAfterRes = await fetch(`${CHAT_URL}/api/crm/media/usage`, {
      headers: { Cookie: authA.cookie },
    });
    const usageAfter = await usageAfterRes.json();
    assert.equal(usageAfter.usedBytes - usageBefore.usedBytes, expectedTotalBytes);
    console.log(`✔ Resource Governor quota accounted: +${expectedTotalBytes} bytes`);

    // 5. Natural-language retrieval via D1-first SSE chat
    const sessRes = await fetch(`${CHAT_URL}/api/b/${tenantA.slug}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "direct" }),
    });
    assert.equal(sessRes.status, 200);
    const sessCookie = sessRes.headers.get("set-cookie").match(/apex_sales_session=([^;]+)/)[0];
    const { sessionId } = await sessRes.json();

    const chat1Res = await fetch(`${CHAT_URL}/api/b/${tenantA.slug}/chat`, {
      method: "POST",
      headers: { Cookie: sessCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, message: "Ambanii wale ghar ki pics bhejo", requestId: `r1_${ts}` }),
    });
    assert.equal(chat1Res.status, 200);
    const sse1 = await chat1Res.text();
    assert.ok(sse1.includes(imgMedia.id), "Expected R2 image media ID in SSE attachment");

    const chat2Res = await fetch(`${CHAT_URL}/api/b/${tenantA.slug}/chat`, {
      method: "POST",
      headers: { Cookie: sessCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, message: "Send its video", requestId: `r2_${ts}` }),
    });
    assert.equal(chat2Res.status, 200);
    const sse2 = await chat2Res.text();
    assert.ok(sse2.includes(vidMedia.id), "Expected R2 video media ID in SSE attachment");
    console.log("✔ Natural-language & contextual retrieval returned grounded R2 media URLs");

    // 6. Verify actual R2 media serving + HTTP Range 206 video playback
    const imgGet = await fetch(`${CHAT_URL}/api/b/${tenantA.slug}/media/${imgMedia.id}`);
    assert.equal(imgGet.status, 200);
    assert.equal(imgGet.headers.get("content-type"), "image/webp");

    const vidRange = await fetch(`${CHAT_URL}/api/b/${tenantA.slug}/media/${vidMedia.id}`, {
      headers: { Range: "bytes=0-63" },
    });
    assert.equal(vidRange.status, 206);
    assert.equal(vidRange.headers.get("content-range"), "bytes 0-63/256");
    assert.equal(vidRange.headers.get("accept-ranges"), "bytes");

    const pdfGet = await fetch(`${CHAT_URL}/api/b/${tenantA.slug}/media/${pdfMedia.id}`);
    assert.equal(pdfGet.status, 200);
    assert.equal(pdfGet.headers.get("content-type"), "application/pdf");
    console.log("✔ Live R2 serving verified: WebP 200, MP4 Range 206 (bytes 0-63/256), PDF 200");

    // 7. Tenant isolation & unauthorized checks
    const crossGet = await fetch(`${CHAT_URL}/api/b/${tenantB.slug}/media/${imgMedia.id}`);
    assert.equal(crossGet.status, 404, "Tenant B must not access Tenant A media");
    const crossDel = await fetch(`${CHAT_URL}/api/crm/media/${imgMedia.id}`, {
      method: "DELETE",
      headers: { Cookie: authB.cookie, "X-CRM-CSRF": authB.csrf },
    });
    assert.equal(crossDel.status, 404, "Tenant B must not delete Tenant A media");
    const unauthUp = await fetch(`${CHAT_URL}/api/crm/properties/${property.id}/media/upload`, {
      method: "POST",
    });
    assert.equal(unauthUp.status, 401);
    console.log("✔ Cross-tenant isolation (404) & unauthenticated upload rejection (401) verified");
  } finally {
    // 8. Delete disposable property & R2 objects, verify quota release
    const delProp = await fetch(`${CHAT_URL}/api/crm/properties/${createdPropId}`, {
      method: "DELETE",
      headers: { Cookie: authA.cookie, "X-CRM-CSRF": authA.csrf },
    });
    assert.equal(delProp.status, 200);
    const usageFinalRes = await fetch(`${CHAT_URL}/api/crm/media/usage`, {
      headers: { Cookie: authA.cookie },
    });
    const usageFinal = await usageFinalRes.json();
    assert.equal(usageFinal.usedBytes, usageBefore.usedBytes, "Storage quota must be released after deletion");
    console.log(`✔ Deleted disposable QA property & R2 objects; storage restored to ${usageFinal.usedBytes} bytes`);
  }

  console.log("=== LIVE PRODUCTION R2 MEDIA VERIFICATION PASSED ===");
}

main().catch((err) => {
  console.error("Live R2 verification failed:", err);
  process.exit(1);
});
