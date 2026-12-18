import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/mongodb";
import { getUserFromCookie } from "@/lib/api/auth";
import { HttpError, ValidationError } from "@/lib/api/validation";
import { getPublicBundleById, purchaseBundle } from "@/lib/bundles/bundleService";
import { logger } from "@/lib/logger";

export async function GET(_request, { params }) {
  try {
    const { id } = await params;
    const db = await getDb();
    const bundle = await getPublicBundleById(db, id);
    return NextResponse.json({ bundle });
  } catch (error) {
    if (error instanceof ValidationError || error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status || 400 });
    }
    logger.error("GET /api/bundles/[id] error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(request, { params }) {
  try {
    const user = await getUserFromCookie(request);
    const buyerAddress = user?.walletAddress || user?.address;
    if (!buyerAddress) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const db = await getDb();
    const receipt = await purchaseBundle(db, {
      bundleId: id,
      buyerAddress,
      txHash: body.txHash,
    });
    return NextResponse.json(receipt, { status: 201 });
  } catch (error) {
    if (error instanceof ValidationError || error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status || 400 });
    }
    logger.error("POST /api/bundles/[id] error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
