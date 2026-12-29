import { scValToNative, xdr } from "@stellar/stellar-sdk";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyIndexedEvent,
  createJsonRpcEventSource,
  runIndexerBatch,
} from "../../src/lib/indexer/stellarIndexer.js";

function createCollection() {
  const records = new Map();

  return {
    records,
    async findOne(query) {
      if (query._id) return records.get(query._id) || null;
      return null;
    },
    async insertOne(doc) {
      if (records.has(doc._id)) {
        const error = new Error("duplicate");
        error.code = 11000;
        throw error;
      }
      records.set(doc._id, doc);
    },
    async deleteOne(query) { records.delete(query._id); },
    async updateOne(query, update, options = {}) {
      const key = query._id || `${query.materialId}:${query.buyerAddress || ""}`;
      const current = records.get(key) || {};
      if (!records.has(key) && !options.upsert) return;
      records.set(key, {
        ...current,
        ...(update.$setOnInsert || {}),
        ...(update.$set || {}),
      });
    },
  };
}

function createDb() {
  const collections = new Map();
  return {
    collection(name) {
      if (!collections.has(name)) collections.set(name, createCollection());
      return collections.get(name);
    },
  };
}

test("applyIndexedEvent writes purchases and entitlement cache idempotently", async () => {
  const db = createDb();
  const event = {
    id: "ledger:tx:1",
    type: "purchase.completed",
    materialId: "material-1",
    buyerAddress: "GBUYER",
    transactionHash: "tx",
  };

  assert.equal((await applyIndexedEvent(db, event)).skipped, false);
  assert.equal((await applyIndexedEvent(db, event)).skipped, true);
});

test("runIndexerBatch stores cursor progress", async () => {
  const db = createDb();
  const result = await runIndexerBatch({
    db,
    eventSource: {
      async getEvents() {
        return { events: [], nextCursor: "cursor-2", lastLedger: 123 };
      },
    },
  });

  assert.deepEqual(result, { applied: 0, skipped: 0, nextCursor: "cursor-2" });
  assert.equal((await db.collection("sync_state").findOne({ _id: "stellar:events" })).cursor, "cursor-2");
});

test("createJsonRpcEventSource supports multiple contract ids", async () => {
  let rpcBody = null;
  const eventSource = createJsonRpcEventSource({
    rpcUrl: "https://rpc.example.test",
    contractId: ["registry-id", "purchase-manager-id"],
    fetchImpl: async (_url, init) => {
      rpcBody = JSON.parse(init.body);
      return {
        async json() {
          return { result: { events: [], cursor: "cursor-3", latestLedger: 456 } };
        },
      };
    },
  });

  const result = await eventSource.getEvents({ cursor: "cursor-2", limit: 25 });

  assert.equal(rpcBody.params.filters.length, 3);
  const requested = rpcBody.params.filters.flatMap((filter) => filter.topics)
    .map((topic) => topic.slice(0, -1).map((name) => scValToNative(xdr.ScVal.fromXDR(name, "base64"))).join("."));
  assert(requested.includes("material.status_changed"));
  assert.deepEqual(rpcBody.params.filters[0].contractIds, ["registry-id", "purchase-manager-id"]);
  assert.equal(rpcBody.params.filters[0].type, "contract");
  assert(rpcBody.params.filters.every((filter) => filter.topics.length <= 5));
  assert.deepEqual(result, { events: [], nextCursor: "cursor-3", lastLedger: 456 });
});

test("applyIndexedEvent mirrors material status without creating a material or changing visibility", async () => {
  const calls = [];
  const db = {
    collection: (name) => ({
      async insertOne() {},
      async updateOne(...args) { if (name === "materials") calls.push([name, ...args]); },
    }),
  };
  const now = new Date("2026-12-23T00:00:00Z");
  await applyIndexedEvent(db, {
    id: "status-1", type: "material.status_changed", materialId: "m1", status: "paused", paused: true, ledger: 9,
  }, { now });

  assert.equal(calls.length, 1);
  const [name, filter, update, options] = calls[0];
  assert.equal(name, "materials");
  assert.equal(filter.materialId, "m1");
  // An older event replayed after a newer one must not match.
  assert.deepEqual(filter.$or, [
    { chainStatusLedger: { $exists: false } },
    { chainStatusLedger: { $lte: 9 } },
  ]);
  assert.deepEqual(update, {
    $set: { chainStatus: "paused", chainPaused: true, chainStatusLedger: 9, updatedAt: now },
  });
  assert.equal(options?.upsert ?? false, false);
});
