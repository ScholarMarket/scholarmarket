import { parseObjectId } from "@/lib/api/validation";

const HIDDEN_VISIBILITIES = new Set(["private", "delisted", "draft"]);

function isPublishableMaterial(material) {
  if (!material) return false;
  if (material.deletedAt != null) return false;
  if (material.published === false || material.status === "unpublished" || material.status === "draft") {
    return false;
  }
  if (material.visibility && HIDDEN_VISIBILITIES.has(String(material.visibility).toLowerCase())) {
    return false;
  }
  return true;
}

/**
 * Load a bundle with its publishable materials and the price it sells for: its
 * own price, or the sum of its materials when it doesn't set one. Archived
 * bundles are off sale, so they load as null.
 *
 * @param {import("mongodb").Db} db
 * @param {string} id
 * @returns {Promise<{ bundle: object, materials: object[], total: number, effectivePrice: number } | null>}
 */
export async function loadBundle(db, id) {
  const bundleObjectId = parseObjectId(id);
  const bundle = await db.collection("bundles").findOne({ _id: bundleObjectId ?? id });
  if (!bundle || bundle.status === "archived") return null;

  const materialObjectIds = (bundle.materialIds || [])
    .map((value) => parseObjectId(value))
    .filter(Boolean);

  const rawMaterials =
    materialObjectIds.length > 0
      ? await db
          .collection("materials")
          .find({
            _id: { $in: materialObjectIds },
            deletedAt: null,
            visibility: { $nin: Array.from(HIDDEN_VISIBILITIES) },
          })
          .toArray()
      : [];

  const materials = rawMaterials.filter(isPublishableMaterial);
  const total = materials.reduce((sum, material) => sum + Number(material.price || 0), 0);
  const effectivePrice = bundle.price === undefined || bundle.price === null ? total : Number(bundle.price);

  return { bundle, materials, total, effectivePrice };
}
