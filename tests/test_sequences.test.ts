import { dataSet } from "dcmjs";
import { describe, expect, it } from "vitest";
import Anonymizer from "../src/anonymizer";
import { loadMinimalInstance } from "./data_for_tests";

// The same original values must get the same new values, no matter where they are
const elements = (): dataSet => ({
  "00080018": { vr: "UI", Value: ["1.2.3"] }, // SOPInstanceUID
  "00080020": { vr: "DA", Value: ["20240101"] }, // StudyDate
  "00080030": { vr: "TM", Value: ["101500"] }, // StudyTime
  "00100010": { vr: "PN", Value: [{ Alphabetic: "Doe^John" }] }, // PatientName
  "00100020": { vr: "LO", Value: ["PATIENT1"] }, // PatientID
  "00100040": { vr: "CS", Value: ["M"] }, // PatientSex, the new name depends on it
});
const sequence = (...items: dataSet[]) => ({ vr: "SQ", Value: items });
const SEQUENCE = "00081140"; // ReferencedImageSequence

async function anonymize(added: dataSet): Promise<dataSet> {
  const dataset = loadMinimalInstance();
  Object.assign(dataset.dict, elements(), added);
  await new Anonymizer({ seed: "seed" }).anonymize(dataset);
  return dataset.dict;
}

function valuesOf(dataset: dataSet) {
  return Object.keys(elements()).map((tag) => dataset[tag].Value);
}

describe("sequences", () => {
  it.each([1, 2, 3])("should anonymize the values in %i items once", async (count) => {
    const items = Array.from({ length: count }, elements);

    const dict = await anonymize({ [SEQUENCE]: sequence(...items) });

    expect(dict[SEQUENCE].Value).toHaveLength(count);
    for (const item of dict[SEQUENCE].Value) {
      expect(valuesOf(item)).toEqual(valuesOf(dict));
    }
    expect(valuesOf(dict)).not.toEqual(valuesOf(elements()));
  });

  it("should anonymize the values in nested sequences once", async () => {
    const outer = () => ({ ...elements(), [SEQUENCE]: sequence(elements(), elements()) });

    const dict = await anonymize({ [SEQUENCE]: sequence(outer(), outer()) });

    for (const item of dict[SEQUENCE].Value) {
      expect(valuesOf(item)).toEqual(valuesOf(dict));
      for (const innerItem of item[SEQUENCE].Value) {
        expect(valuesOf(innerItem)).toEqual(valuesOf(dict));
      }
    }
  });

  it("should keep an empty sequence", async () => {
    const dict = await anonymize({ [SEQUENCE]: sequence() });

    expect(dict[SEQUENCE].Value).toEqual([]);
  });
});
