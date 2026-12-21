/**
 * End-to-End API Integration Test Suite — covers all 31 API endpoints,
 * FRD Section 16.1, RBAC, Multi-Tenancy, Shelf-Life/Diversion/Retarder/Rejection,
 * Stock Ledger/Count, Build RMC CSV Import, Excel Exports, Public Customer Links,
 * Offline Stage Replay Deduplication, and Cron Auth.
 */
import assert from "node:assert/strict";

const BASE = process.env.API_BASE_URL || "http://localhost:3000";
const CRON_SECRET = process.env.CRON_SECRET || "rmc-cloud-cron-secret";

class Client {
  constructor() {
    this.cookie = "";
  }
  async req(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (this.cookie) headers.cookie = this.cookie;
    if (opts.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
    const res = await fetch(`${BASE}${path}`, { ...opts, headers });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      const m = setCookie.match(/rmc_session=([^;]+)/);
      if (m) this.cookie = m[1] ? `rmc_session=${m[1]}` : "";
    }
    const contentType = res.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await res.json().catch(() => null)
      : await res.arrayBuffer();
    return { status: res.status, data, headers: res.headers };
  }
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}\n        ${err?.stack || err}`);
  }
}

async function run() {
  console.log(`\nRunning RMC Cloud API E2E suite against ${BASE}...\n`);

  const anon = new Client();
  const disp = new Client();
  const batcher = new Client();
  const driver = new Client();
  const fieldOfficer = new Client();
  const qc = new Client();
  const pm = new Client();
  const stores = new Client();
  const apex = new Client();

  let demoUsers = [];

  await test("1. Auth: unauthenticated requests rejected with 401 & /api/auth/me lists demo users", async () => {
    const board = await anon.req("/api/dispatch/board");
    assert.equal(board.status, 401);
    const me = await anon.req("/api/auth/me");
    assert.equal(me.status, 200);
    assert.equal(me.data.data.user, null);
    demoUsers = me.data.data.demoUsers;
    assert.ok(demoUsers.length >= 8, "Expected at least 8 demo users");
  });

  await test("2. Auth: OTP request, invalid OTP rejection, valid OTP login & logout", async () => {
    const reqOtp = await anon.req("/api/auth/request-otp", {
      method: "POST",
      body: JSON.stringify({ mobile: "9000000002" }),
    });
    assert.equal(reqOtp.status, 200);
    const otp = reqOtp.data.data.demoOtp;
    assert.ok(otp, "Expected demoOtp in demo mode");

    const bad = await anon.req("/api/auth/verify-otp", {
      method: "POST",
      body: JSON.stringify({ mobile: "9000000002", otp: "000000" }),
    });
    assert.equal(bad.status, 401);

    const good = await anon.req("/api/auth/verify-otp", {
      method: "POST",
      body: JSON.stringify({ mobile: "9000000002", otp }),
    });
    assert.equal(good.status, 200);

    const me = await anon.req("/api/auth/me");
    assert.equal(me.data.data.user.mobile, "9000000002");

    const out = await anon.req("/api/auth/logout", { method: "POST" });
    assert.equal(out.status, 200);
  });

  async function reauthAll() {
    const me = await anon.req("/api/auth/me");
    demoUsers = me.data.data.demoUsers;
    for (const [client, pred] of [
      [disp, (u) => u.roles.includes("DISPATCHER") && u.companyName.includes("Deccan")],
      [batcher, (u) => u.roles.includes("BATCHING_OPERATOR") && u.companyName.includes("Deccan")],
      [driver, (u) => u.roles.includes("DRIVER") && u.companyName.includes("Deccan")],
      [fieldOfficer, (u) => u.roles.includes("FIELD_OFFICER") && !u.roles.includes("DRIVER") && u.companyName.includes("Deccan")],
      [qc, (u) => u.roles.includes("QC") && u.companyName.includes("Deccan")],
      [pm, (u) => u.roles.includes("PLANT_MANAGER") && u.companyName.includes("Deccan")],
      [stores, (u) => u.roles.includes("PLANT_STORES") && u.companyName.includes("Deccan")],
      [apex, (u) => u.companyName.includes("Apex")],
    ]) {
      const u = demoUsers.find(pred);
      assert.ok(u, "Could not find required demo user");
      const r = await client.req("/api/demo/switch-user", {
        method: "POST",
        body: JSON.stringify({ userId: u.id }),
      });
      assert.equal(r.status, 200);
    }
  }

  await test("3. Demo Role Switching for all roles + Reset Demo Data baseline", async () => {
    await reauthAll();
    const reset = await disp.req("/api/demo/simulate", {
      method: "POST",
      body: JSON.stringify({ action: "RESET_DEMO" }),
    });
    assert.equal(reset.status, 200);
    await reauthAll();
  });

  let boardData;
  let s1Order;
  let s2Order;
  let activeLoad1;

  await test("4. Dispatch Board & RBAC (Stores 403, Batcher 200, Dispatcher 200)", async () => {
    const storesBoard = await stores.req("/api/dispatch/board");
    assert.equal(storesBoard.status, 403);

    const batcherBoard = await batcher.req("/api/dispatch/board");
    assert.equal(batcherBoard.status, 200);

    const dispBoard = await disp.req("/api/dispatch/board");
    assert.equal(dispBoard.status, 200);
    boardData = dispBoard.data.data;
    assert.ok(boardData.orders.length >= 2, "Expected seeded orders");
    s1Order = boardData.orders.find((o) => o.orderedQtyM3 === 60);
    s2Order = boardData.orders.find((o) => o.orderedQtyM3 === 28);
    assert.ok(s1Order && s2Order, "Expected 60m3 S1 and 28m3 S2 orders");
    activeLoad1 = boardData.activeLoads[0];
    assert.ok(activeLoad1, "Expected seeded active load");
  });

  await test("5. Multi-Tenancy Isolation (Apex cannot access Deccan orders or loads)", async () => {
    const apexOrders = await apex.req("/api/orders");
    assert.equal(apexOrders.status, 200);
    assert.ok(!apexOrders.data.data.orders.some((o) => o.id === s1Order.id));

    const crossOrder = await apex.req(`/api/orders/${s1Order.id}`);
    assert.equal(crossOrder.status, 404);

    const crossStage = await apex.req(`/api/loads/${activeLoad1.id}/stage`, {
      method: "POST",
      body: JSON.stringify({ stage: "REACHED_SITE" }),
    });
    assert.ok([403, 404].includes(crossStage.status));
  });

  await test("6. Order Feasibility, Creation & Build RMC CSV Import", async () => {
    const feas = await disp.req("/api/orders/feasibility", {
      method: "POST",
      body: JSON.stringify({
        plantId: s1Order.plantId,
        gradeId: s1Order.gradeId,
        pourRateM3PerHr: 30,
        travelTimeMin: 95,
      }),
    });
    assert.equal(feas.status, 200);
    assert.equal(feas.data.data.feasibility.status, "WARNING");

    const badOrder = await disp.req("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        plantId: s1Order.plantId,
        customerId: s1Order.customerId,
        siteId: s1Order.siteId,
        gradeId: s1Order.gradeId,
        orderedQtyM3: -10,
        pourDate: s1Order.pourDate,
        pourStartAt: new Date().toISOString(),
        pourRateM3PerHr: 21,
      }),
    });
    assert.equal(badOrder.status, 400);

    const csvPreview = await disp.req("/api/orders/import", {
      method: "POST",
      body: JSON.stringify({
        csvText: `plantCode,siteName,gradeCode,qtyM3,pourDate,pourTime,pourRate,buildRmcRef\nHYD1,${s2Order.site.name},M25,14,${s1Order.pourDate},11:00,21,BRMC-TEST-01`,
        commit: false,
      }),
    });
    assert.equal(csvPreview.status, 200);
    assert.equal(csvPreview.data.data.validCount, 1);
    assert.equal(csvPreview.data.data.errors.length, 0);

    const csvCommit = await disp.req("/api/orders/import", {
      method: "POST",
      body: JSON.stringify({
        csvText: `plantCode,siteName,gradeCode,qtyM3,pourDate,pourTime,pourRate,buildRmcRef\nHYD1,${s2Order.site.name},M25,14,${s1Order.pourDate},11:00,21,BRMC-TEST-01`,
        commit: true,
      }),
    });
    assert.equal(csvCommit.status, 200);
    assert.equal(csvCommit.data.data.importedCount, 1);
  });

  await test("7. Public Site-Ready Link (Reject incomplete checks, Accept all 3 checks) & Public Track Link", async () => {
    const orderDetail = await disp.req(`/api/orders/${s1Order.id}`);
    assert.equal(orderDetail.status, 200);
    const ord = orderDetail.data.data.order;
    const siteReadyToken = ord.siteTokens?.[0]?.token;
    assert.ok(siteReadyToken, "Expected site-ready token on order");

    const getPub = await anon.req(`/api/public/site-ready/${siteReadyToken}`);
    assert.equal(getPub.status, 200);

    const partial = await anon.req(`/api/public/site-ready/${siteReadyToken}`, {
      method: "POST",
      body: JSON.stringify({ siteStatus: "READY", checks: { pumpReady: true, accessClear: true, labourPresent: false } }),
    });
    assert.equal(partial.status, 400);

    const ok = await anon.req(`/api/public/site-ready/${siteReadyToken}`, {
      method: "POST",
      body: JSON.stringify({ siteStatus: "READY", checks: { pumpReady: true, accessClear: true, labourPresent: true } }),
    });
    assert.equal(ok.status, 200);

    // Public Track link
    const trackToken = ord.siteTokens.find((t) => t.purpose === "TRACK_TRUCK")?.token;
    assert.ok(trackToken, "Expected TRACK_TRUCK token on order");
    const track = await anon.req(`/api/public/track/${trackToken}`);
    assert.equal(track.status, 200);
    assert.ok(track.data.data.orderNo || track.data.data.loads, "Expected tracking payload on public track link");
  });

  await test("8. Batch Queue, Truck Assignment Re-planning & Atomic Stock Deduction", async () => {
    const stockBefore = await stores.req("/api/stock");
    assert.equal(stockBefore.status, 200);
    const cementBefore = stockBefore.data.data.items.find((i) => i.code.includes("CEM"))?.currentStock;

    const q = await batcher.req("/api/batch-queue");
    assert.equal(q.status, 200);
    const queuedLoad = q.data.data.queue.find((l) => l.siteAllowsBatch) || q.data.data.queue[0];
    assert.ok(queuedLoad, "Expected a load in batch queue");

    const trucks = q.data.data.vehicles;
    assert.ok(trucks.length > 0, "Expected available trucks");

    // Assign truck
    const assign = await disp.req(`/api/loads/${queuedLoad.id}/assign`, {
      method: "POST",
      body: JSON.stringify({ truckVehicleId: trucks[0].id }),
    });
    assert.equal(assign.status, 200);

    // Batch load
    const batchRes = await batcher.req(`/api/loads/${queuedLoad.id}/batch`, {
      method: "POST",
      body: JSON.stringify({ truckVehicleId: trucks[0].id, batchedQtyM3: 7 }),
    });
    assert.equal(batchRes.status, 200);

    const stockAfter = await stores.req("/api/stock");
    const cementAfter = stockAfter.data.data.items.find((i) => i.code.includes("CEM"))?.currentStock;
    assert.ok(cementAfter < cementBefore, `Expected cement stock to deduct (${cementBefore} -> ${cementAfter})`);
  });

  await test("9. Driver Stages, Field Officer RBAC, Offline Replay Dedup, GPS Tracking & e-POD Validation", async () => {
    const mine = await driver.req("/api/loads/mine");
    assert.equal(mine.status, 200);
    const trip = mine.data.data.loads.find((l) => l.status === "IN_TRANSIT" || l.status === "BATCHED");
    assert.ok(trip, "Expected active trip for driver");

    // Field officer cannot record REACHED_SITE (403)
    const foDenied = await fieldOfficer.req(`/api/loads/${trip.id}/stage`, {
      method: "POST",
      body: JSON.stringify({ stage: "REACHED_SITE" }),
    });
    assert.equal(foDenied.status, 403);

    // GPS tracking update by driver
    const gps = await driver.req("/api/tracking/location", {
      method: "POST",
      body: JSON.stringify({
        loadId: trip.id,
        lat: trip.order.site.lat,
        lng: trip.order.site.lng,
        speedKmh: 10,
      }),
    });
    assert.equal(gps.status, 200);

    // Stage with clientEventId + replay dedup
    const evtId = `test-evt-${Date.now()}`;
    const pourStart1 = await driver.req(`/api/loads/${trip.id}/stage`, {
      method: "POST",
      body: JSON.stringify({ stage: "POUR_STARTED", clientEventId: evtId }),
    });
    assert.equal(pourStart1.status, 200);

    const pourStartReplay = await driver.req(`/api/loads/${trip.id}/stage`, {
      method: "POST",
      body: JSON.stringify({ stage: "POUR_STARTED", clientEventId: evtId }),
    });
    assert.equal(pourStartReplay.status, 200);
    assert.equal(pourStartReplay.data.data.deduplicated, true);

    // Field officer CAN record POUR_ENDED
    const pourEnd = await fieldOfficer.req(`/api/loads/${trip.id}/stage`, {
      method: "POST",
      body: JSON.stringify({ stage: "POUR_ENDED" }),
    });
    assert.equal(pourEnd.status, 200);

    // e-POD negative slump rejected (400)
    const negSlump = await driver.req(`/api/loads/${trip.id}/epod`, {
      method: "POST",
      body: JSON.stringify({
        receivedQtyM3: 7,
        receiverName: "Arjun Rao",
        otp: trip.deliveryOtpPlain,
        slumpMm: -15,
      }),
    });
    assert.equal(negSlump.status, 400);

    // e-POD invalid OTP rejected (400)
    const badOtp = await driver.req(`/api/loads/${trip.id}/epod`, {
      method: "POST",
      body: JSON.stringify({
        receivedQtyM3: 7,
        receiverName: "Arjun Rao",
        otp: "9999",
        slumpMm: null,
      }),
    });
    assert.equal(badOtp.status, 400);

    // e-POD valid OTP with optional null slump accepted (200)
    const epodOk = await driver.req(`/api/loads/${trip.id}/epod`, {
      method: "POST",
      body: JSON.stringify({
        receivedQtyM3: 7,
        receiverName: "Arjun Rao",
        otp: trip.deliveryOtpPlain,
        slumpMm: null,
      }),
    });
    assert.equal(epodOk.status, 200);

    // Field officer cannot record BACK_AT_PLANT (403); driver can (200)
    const foBack = await fieldOfficer.req(`/api/loads/${trip.id}/stage`, {
      method: "POST",
      body: JSON.stringify({ stage: "BACK_AT_PLANT" }),
    });
    assert.equal(foBack.status, 403);

    const drvBack = await driver.req(`/api/loads/${trip.id}/stage`, {
      method: "POST",
      body: JSON.stringify({ stage: "BACK_AT_PLANT" }),
    });
    assert.equal(drvBack.status, 200);
  });

  await test("10. Shelf-Life Retarder (RBAC + Cumulative 60m Cap), Diversion Reconciliation & Rejection", async () => {
    // Reset clean baseline for clean Section 16.1 diversion & retarder test
    const reset = await disp.req("/api/demo/simulate", {
      method: "POST",
      body: JSON.stringify({ action: "RESET_DEMO" }),
    });
    assert.equal(reset.status, 200);
    await reauthAll();

    const b = (await disp.req("/api/dispatch/board")).data.data;
    const load1 = b.activeLoads[0];
    const targetS2 = b.orders.find((o) => o.orderedQtyM3 === 28);
    assert.ok(load1 && targetS2);

    // Advance age to 95m (AMBER)
    const adv = await disp.req("/api/demo/simulate", {
      method: "POST",
      body: JSON.stringify({ action: "FAST_FORWARD_AGE", loadId: load1.id, minutes: 95 }),
    });
    assert.equal(adv.status, 200);

    // Dispatcher blocked from retarder (403)
    const dispRet = await disp.req(`/api/loads/${load1.id}/retarder`, {
      method: "POST",
      body: JSON.stringify({ extensionMin: 30, reason: "Traffic delay" }),
    });
    assert.equal(dispRet.status, 403);

    // QC approves +30m (200), then +40m rejected (>60m cumulative cap, 400)
    const qcRet1 = await qc.req(`/api/loads/${load1.id}/retarder`, {
      method: "POST",
      body: JSON.stringify({ extensionMin: 30, reason: "Traffic delay" }),
    });
    assert.equal(qcRet1.status, 200);

    const qcRet2 = await qc.req(`/api/loads/${load1.id}/retarder`, {
      method: "POST",
      body: JSON.stringify({ extensionMin: 40, reason: "Second delay" }),
    });
    assert.equal(qcRet2.status, 400);

    // Put S1 on HOLD, then Divert Load 1 to S2
    const hold = await disp.req(`/api/orders/${load1.orderId}/site-status`, {
      method: "POST",
      body: JSON.stringify({ siteStatus: "HOLD", reason: "PUMP_NOT_READY" }),
    });
    assert.equal(hold.status, 200, `Hold failed: ${JSON.stringify(hold.data)}`);

    const div = await disp.req(`/api/loads/${load1.id}/divert`, {
      method: "POST",
      body: JSON.stringify({ targetOrderId: targetS2.id, reason: "S1 pump breakdown" }),
    });
    assert.equal(div.status, 200, `Divert failed: ${JSON.stringify(div.data)}`);
    assert.ok(div.data.data.replacement, "Expected replacement load for S1");

    // Verify S2 total active planned/batched qty stays reconciled to 28 m3
    const s2After = (await disp.req(`/api/orders/${targetS2.id}`)).data.data.order;
    const s2ActiveTotal = s2After.loads
      .filter((l) => !["CANCELLED", "DIVERTED", "REJECTED"].includes(l.status))
      .reduce((s, l) => s + (l.batchedQtyM3 ?? l.plannedQtyM3), 0);
    assert.equal(s2ActiveTotal, 28, `Expected S2 reconciled total = 28 m3, got ${s2ActiveTotal}`);

    // Test Reject on a newly batched load (on S2, which is READY)
    const s2Planned = s2After.loads.find((l) => ["PLANNED", "QUEUED"].includes(l.status));
    const q = (await batcher.req("/api/batch-queue")).data.data;
    const bRes = await batcher.req(`/api/loads/${s2Planned.id}/batch`, {
      method: "POST",
      body: JSON.stringify({ truckVehicleId: q.vehicles[0].id, batchedQtyM3: 7 }),
    });
    assert.equal(bRes.status, 200);

    const rej = await qc.req(`/api/loads/${s2Planned.id}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason: "EXPIRED", notes: "Slump lost" }),
    });
    assert.equal(rej.status, 200);
  });

  await test("11. Stock Receipts, Physical Count Variance & Role-Gated Approval", async () => {
    const st = (await stores.req("/api/stock")).data.data;
    const plantId = st.plants[0].id;
    const mat = st.items[0];

    const rec = await stores.req("/api/stock", {
      method: "POST",
      body: JSON.stringify({
        action: "RECORD_RECEIPT",
        plantId,
        materialId: mat.materialId,
        receivedQty: 5,
        supplier: "UltraTech Demo",
        vehicleNo: "TS09AB1234",
      }),
    });
    assert.equal(rec.status, 201);

    const cnt = await stores.req("/api/stock", {
      method: "POST",
      body: JSON.stringify({ action: "START_COUNT", plantId }),
    });
    assert.equal(cnt.status, 201);
    const countId = cnt.data.data.count.id;
    const firstLine = cnt.data.data.count.lines[0];

    const upd = await stores.req("/api/stock", {
      method: "POST",
      body: JSON.stringify({
        action: "UPDATE_COUNT_LINES",
        countId,
        lines: [{ id: firstLine.id, countedQty: Math.max(0, firstLine.systemQty - 5) }],
      }),
    });
    assert.equal(upd.status, 200);

    // Stores cannot approve count (403)
    const storesApprove = await stores.req("/api/stock", {
      method: "POST",
      body: JSON.stringify({ action: "APPROVE_COUNT", countId }),
    });
    assert.equal(storesApprove.status, 403);

    // Plant Manager approves count (200)
    const pmApprove = await pm.req("/api/stock", {
      method: "POST",
      body: JSON.stringify({ action: "APPROVE_COUNT", countId }),
    });
    assert.equal(pmApprove.status, 200);
  });

  await test("12. Reports, Excel Exports (.xlsx), Master Data, Settings Guardrails, Notifications & Cron Auth", async () => {
    const rep = await disp.req("/api/reports");
    assert.equal(rep.status, 200);
    assert.ok(rep.data.data.daily, "Expected daily summary in reports");

    const expLoads = await disp.req("/api/exports?type=loads");
    assert.equal(expLoads.status, 200);
    assert.ok(expLoads.data.byteLength > 1000, "Expected non-empty loads .xlsx workbook");

    const expStock = await stores.req("/api/exports?type=stock");
    assert.equal(expStock.status, 200);
    assert.ok(expStock.data.byteLength > 1000, "Expected non-empty stock .xlsx workbook");

    const md = await pm.req("/api/master-data");
    assert.equal(md.status, 200);
    assert.ok(md.data.data.plants.length > 0);

    const setGet = await pm.req("/api/settings");
    assert.equal(setGet.status, 200);

    // Invalid shelf life rejected (amber >= red)
    const setBad = await pm.req("/api/settings", {
      method: "PATCH",
      body: JSON.stringify({
        level: "COMPANY",
        settings: { shelfLifeMin: 120, amberThresholdMin: 110, redThresholdMin: 105 },
      }),
    });
    assert.equal(setBad.status, 400);

    // Valid shelf life update accepted
    const setOk = await pm.req("/api/settings", {
      method: "PATCH",
      body: JSON.stringify({
        level: "COMPANY",
        settings: { shelfLifeMin: 120, amberThresholdMin: 90, redThresholdMin: 105 },
      }),
    });
    assert.equal(setOk.status, 200);

    const notif = await disp.req("/api/notifications");
    assert.equal(notif.status, 200);
    assert.ok(Array.isArray(notif.data.data.notifications));

    // Cron auth
    const cronUnauth = await anon.req("/api/cron/tick");
    assert.equal(cronUnauth.status, 401);
    const cronAuth = await anon.req("/api/cron/tick", {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    assert.equal(cronAuth.status, 200);
  });

  await test("13. Automatic Driver Stage Notifications & 2-Level Stage SLA Escalations (L1 Plant/Field, L2 MD)", async () => {
    const reset = await disp.req("/api/demo/simulate", {
      method: "POST",
      body: JSON.stringify({ action: "RESET_DEMO" }),
    });
    assert.equal(reset.status, 200);
    await reauthAll();

    // Also authenticate MD & Plant Manager
    const md = new Client();
    const mdUser = demoUsers.find((u) => u.roles.includes("MD") && u.companyName.includes("Deccan"));
    assert.ok(mdUser, "Seeded MD user must exist");
    const mdSw = await md.req("/api/demo/switch-user", {
      method: "POST",
      body: JSON.stringify({ userId: mdUser.id }),
    });
    assert.equal(mdSw.status, 200);

    // Invalid Stage SLA rejected (400)
    const badSla = await pm.req("/api/settings", {
      method: "PATCH",
      body: JSON.stringify({
        level: "COMPANY",
        settings: { stageSlas: { IN_TRANSIT: 0 }, stageSlaL2GraceMin: 15 },
      }),
    });
    assert.equal(badSla.status, 400);

    // Configure Stage SLAs cleanly: IN_TRANSIT = 45m, AT_SITE = 20m, L2 grace = 15m
    const okSla = await pm.req("/api/settings", {
      method: "PATCH",
      body: JSON.stringify({
        level: "COMPANY",
        settings: {
          stageSlas: {
            BATCHED: 15,
            IN_TRANSIT: 45,
            AT_SITE: 20,
            POURING: 45,
            POURED: 15,
            DELIVERED: 45,
          },
          stageSlaL2GraceMin: 15,
        },
      }),
    });
    assert.equal(okSla.status, 200);

    // Get Driver's IN_TRANSIT load and fast-forward by 30m (seeded ~25m ago -> ~55m elapsed -> LEVEL_1, < 60m LEVEL_2)
    const board1 = (await disp.req("/api/dispatch/board")).data.data;
    const load1 = board1.activeLoads[0];
    assert.ok(load1, "Expected seeded active IN_TRANSIT load");

    const ff1 = await disp.req("/api/demo/simulate", {
      method: "POST",
      body: JSON.stringify({ action: "FAST_FORWARD_AGE", loadId: load1.id, minutes: 25 }),
    });
    assert.equal(ff1.status, 200);

    // Verify Level 1 Escalation sent to Plant Manager & Field Officer, NOT MD yet
    const pmNotifs1 = (await pm.req("/api/notifications")).data.data.notifications;
    const foNotifs1 = (await fieldOfficer.req("/api/notifications")).data.data.notifications;
    const mdNotifs1 = (await md.req("/api/notifications")).data.data.notifications;
    assert.ok(pmNotifs1.some((n) => n.eventType === "STAGE_SLA_ESCALATION_L1" && n.loadId === load1.id));
    assert.ok(foNotifs1.some((n) => n.eventType === "STAGE_SLA_ESCALATION_L1" && n.loadId === load1.id));
    assert.ok(!mdNotifs1.some((n) => n.eventType === "STAGE_SLA_ESCALATION_L2" && n.loadId === load1.id));

    // Fast-forward another 20m -> past 60m (45m SLA + 15m L2 grace) -> LEVEL_2 escalates to MD
    const ff2 = await disp.req("/api/demo/simulate", {
      method: "POST",
      body: JSON.stringify({ action: "FAST_FORWARD_AGE", loadId: load1.id, minutes: 20 }),
    });
    assert.equal(ff2.status, 200);

    const mdNotifs2 = (await md.req("/api/notifications")).data.data.notifications;
    assert.ok(mdNotifs2.some((n) => n.eventType === "STAGE_SLA_ESCALATION_L2" && n.loadId === load1.id));

    // Dispatch board exposes sla.level === "LEVEL_2"
    const board2 = (await disp.req("/api/dispatch/board")).data.data;
    const updatedL1 = board2.activeLoads.find((l) => l.id === load1.id);
    assert.equal(updatedL1.sla.level, "LEVEL_2");

    // Driver updates stages: REACHED_SITE & POUR_STARTED -> automatically notifies Dispatcher, Field Officer, Plant Manager (not Driver)
    const rSite = await driver.req(`/api/loads/${load1.id}/stage`, {
      method: "POST",
      body: JSON.stringify({ stage: "REACHED_SITE" }),
    });
    assert.equal(rSite.status, 200);

    const pStart = await driver.req(`/api/loads/${load1.id}/stage`, {
      method: "POST",
      body: JSON.stringify({ stage: "POUR_STARTED" }),
    });
    assert.equal(pStart.status, 200);

    const dispNotifs = (await disp.req("/api/notifications")).data.data.notifications;
    const drvNotifs = (await driver.req("/api/notifications")).data.data.notifications;
    assert.ok(dispNotifs.some((n) => n.eventType === "REACHED_SITE" && n.loadId === load1.id));
    assert.ok(dispNotifs.some((n) => n.eventType === "POUR_STAGE" && n.loadId === load1.id));
    // Actor (Driver) should NOT receive their own POUR_STAGE update
    assert.ok(!drvNotifs.some((n) => n.eventType === "POUR_STAGE" && n.loadId === load1.id));

    // Final clean demo reset
    const finalReset = await disp.req("/api/demo/simulate", {
      method: "POST",
      body: JSON.stringify({ action: "RESET_DEMO" }),
    });
    assert.equal(finalReset.status, 200);
  });

  console.log(`\nAPI E2E Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
