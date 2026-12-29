import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getUserFromCookie } from "@/lib/api/auth";
import { HttpError, ValidationError } from "@/lib/api/validation";
import { purchaseBundle } from "@/lib/bundles/bundleService";
import { logger } from "@/lib/logger";
import { loadBundle } from "@/lib/marketplace/bundles";
import { publicMaterial } from "@/lib/materials/publicMaterial";

export async function GET(_request, { params }) {
  const { id } = await params;
  const db = await getDb();
  const loaded = await loadBundle(db, id);
  if (!loaded) {
    return NextResponse.json({ error: "Bundle not found" }, { status: 404 });
  }

  const { bundle, materials, total, effectivePrice } = loaded;
  const savings = Number.isFinite(effectivePrice) ? Math.max(0, total - effectivePrice) : 0;

  return NextResponse.json({
    ...bundle,
    id: String(bundle._id),
    materials: materials.map(publicMaterial),
    total,
    savings,
  });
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
