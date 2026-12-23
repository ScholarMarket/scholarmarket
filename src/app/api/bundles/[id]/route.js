import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { loadBundle } from "@/lib/marketplace/bundles";

export async function GET(_request, { params }) {
  const id = (await params).id;
  const loaded = await loadBundle(await getDb(), id);
  if (!loaded) {
    return NextResponse.json({ error: "Bundle not found" }, { status: 404 });
  }

  const { bundle, materials, total, effectivePrice } = loaded;
  const savings = Number.isFinite(effectivePrice) ? Math.max(0, total - effectivePrice) : 0;

  return NextResponse.json({
    ...bundle,
    id: String(bundle._id),
    materials,
    total,
    savings,
  });
}
