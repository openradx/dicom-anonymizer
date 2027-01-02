import { data, dataSet } from "dcmjs";

/**
 * Deletes the values read from the file that no longer belong to the value of their element, also
 * in sequence items. dcmjs makes the same comparison to decide which of both it writes to a file.
 */
export function deleteOutdatedRawValues(dataset: dataSet) {
  // Custom handlers can leave empty items and elements
  for (const element of Object.values(dataset ?? {})) {
    if (!element) {
      continue;
    }
    if (
      element._rawValue &&
      !isEqual(element.Value, formatRawValue(element.vr, element._rawValue))
    ) {
      delete element._rawValue;
    }
    if (element.vr == "SQ" && Array.isArray(element.Value)) {
      for (const item of element.Value) {
        deleteOutdatedRawValues(item);
      }
    }
  }
}

function formatRawValue(vr: string, rawValue: unknown): unknown {
  const representation = data.ValueRepresentation.createByTypeString(vr);
  const format = (value: unknown) =>
    typeof value === "string" ? representation.applyFormatting(value) : value;

  return Array.isArray(rawValue) ? rawValue.map(format) : format(rawValue);
}

function isEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  // Two different buffers have no keys to compare
  if (!isObject(a) || !isObject(b) || a instanceof ArrayBuffer || b instanceof ArrayBuffer) {
    return false;
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => key in b && isEqual(a[key], b[key]))
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
