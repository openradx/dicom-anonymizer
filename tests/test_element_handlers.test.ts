import { data, type dataSet } from "dcmjs";
import { beforeEach, describe, expect, it } from "vitest";
import Anonymizer, { type ElementHandler } from "../src/anonymizer";
import { loadMinimalInstance, lookupTag, populateTag } from "./data_for_tests";

const PATIENT_ID = lookupTag("PatientID").tag;
const PATIENT_AGE = lookupTag("PatientAge").tag;
const STUDY_DATE = lookupTag("StudyDate").tag;

function setValue(tag: string, value: string): ElementHandler {
  return (dataset, dataTag) => {
    if (dataTag !== tag) {
      return false;
    }
    dataset[dataTag].Value = [value];
    return true;
  };
}

describe("custom element handlers", () => {
  let dataset: data.DicomDict;
  let anonymizer: Anonymizer;

  beforeEach(() => {
    dataset = loadMinimalInstance();
    populateTag(dataset, "PatientID", "1234");
    populateTag(dataset, "PatientAge", "004D");
    anonymizer = new Anonymizer({ seed: "seed" });
  });

  it("should be called before the built-in handlers", async () => {
    anonymizer.addElementHandler(setValue(PATIENT_ID, "CUSTOM"));

    await anonymizer.anonymize(dataset);

    expect(dataset.dict[PATIENT_ID].Value).toEqual(["CUSTOM"]);
  });

  it("should be called before the protected tags", async () => {
    anonymizer = new Anonymizer({ protectedTags: ["PatientID"] });
    anonymizer.addElementHandler(setValue(PATIENT_ID, "CUSTOM"));

    await anonymizer.anonymize(dataset);

    expect(dataset.dict[PATIENT_ID].Value).toEqual(["CUSTOM"]);
  });

  it("should be called in reverse order", async () => {
    anonymizer.addElementHandler(setValue(PATIENT_ID, "FIRST"));
    anonymizer.addElementHandler(setValue(PATIENT_ID, "LAST"));

    await anonymizer.anonymize(dataset);

    expect(dataset.dict[PATIENT_ID].Value).toEqual(["LAST"]);
  });

  it("should leave the element to the other handlers if they return false", async () => {
    const expected = loadMinimalInstance();
    populateTag(expected, "PatientID", "1234");
    populateTag(expected, "PatientAge", "004D");
    await new Anonymizer({ seed: "seed" }).anonymize(expected);
    const tags: string[] = [];
    anonymizer.addElementHandler(async (_, tag) => {
      tags.push(tag);
      return false;
    });

    await anonymizer.anonymize(dataset);

    expect(dataset.dict).toEqual(expected.dict);
    expect(tags).toEqual(expect.arrayContaining(["00020003", PATIENT_ID, PATIENT_AGE]));
  });

  it("should be able to remove elements, also in sequence items", async () => {
    const item = new data.DicomDict({});
    populateTag(item, "PatientAge", "004D");
    populateTag(dataset, "ReferencedStudySequence", item.dict);
    anonymizer.addElementHandler((dataset, tag) => {
      if (tag !== PATIENT_AGE) {
        return false;
      }
      delete dataset[tag];
      return true;
    });

    await anonymizer.anonymize(dataset);

    expect(dataset.dict).not.toHaveProperty(PATIENT_AGE);
    expect(item.dict).not.toHaveProperty(PATIENT_AGE);
  });

  it("should be able to remove an element without returning true", async () => {
    anonymizer.addElementHandler((dataset, tag) => {
      if (tag === PATIENT_AGE) {
        delete dataset[tag];
      }
      return false;
    });

    await anonymizer.anonymize(dataset);

    expect(dataset.dict).not.toHaveProperty(PATIENT_AGE);
  });

  it("should be able to remove another element that follows", async () => {
    anonymizer.addElementHandler((dataset, tag) => {
      if (tag === STUDY_DATE) {
        delete dataset[PATIENT_AGE];
      }
      return false;
    });

    await anonymizer.anonymize(dataset);

    expect(dataset.dict).not.toHaveProperty(PATIENT_AGE);
  });

  it("should not leave the original value next to the new one", async () => {
    dataset = data.DicomMessage.readFile(dataset.write());
    anonymizer.addElementHandler(setValue(PATIENT_AGE, "000Y"));

    await anonymizer.anonymize(dataset);

    expect(JSON.stringify(dataset.dict)).not.toContain("004D");
    dataset = data.DicomMessage.readFile(dataset.write());
    expect(dataset.dict[PATIENT_AGE].Value).toEqual(["000Y"]);
  });

  describe("that change an element and return false", () => {
    const PATIENT_NAME = lookupTag("PatientName").tag;
    const STUDY_DESCRIPTION = lookupTag("StudyDescription").tag;
    const RESCALE_SLOPE = lookupTag("RescaleSlope").tag;

    // Calls the change for the element with the tag, and leaves it to the other handlers
    function change(tag: string, changeElement: (dataset: dataSet) => void): ElementHandler {
      return (dataset, dataTag) => {
        if (dataTag === tag) {
          changeElement(dataset);
        }
        return false;
      };
    }

    async function anonymizeFile() {
      dataset = data.DicomMessage.readFile(dataset.write());
      expect(JSON.stringify(dataset.dict)).toContain("ORIGINAL");
      await anonymizer.anonymize(dataset);
    }

    it("should not leave the original value", async () => {
      populateTag(dataset, "StudyDescription", "ORIGINAL");
      anonymizer.addElementHandler(
        change(STUDY_DESCRIPTION, (dataset) => {
          dataset[STUDY_DESCRIPTION].Value = ["CUSTOM"];
        }),
      );

      await anonymizeFile();

      expect(JSON.stringify(dataset.dict)).not.toContain("ORIGINAL");
      dataset = data.DicomMessage.readFile(dataset.write());
      expect(dataset.dict[STUDY_DESCRIPTION].Value).toEqual(["CUSTOM"]);
    });

    it("should not leave the original value of protected tags", async () => {
      populateTag(dataset, "PatientName", "ORIGINAL^NAME");
      anonymizer = new Anonymizer({ protectedTags: ["PatientName"] });
      anonymizer.addElementHandler(
        change(PATIENT_NAME, (dataset) => {
          dataset[PATIENT_NAME].Value[0].Alphabetic = "CUSTOM^NAME";
        }),
      );

      await anonymizeFile();

      expect(JSON.stringify(dataset.dict)).not.toContain("ORIGINAL");
      dataset = data.DicomMessage.readFile(dataset.write());
      expect(dataset.dict[PATIENT_NAME].Value[0].Alphabetic).toEqual("CUSTOM^NAME");
    });

    it("should not leave the original value in sequence items", async () => {
      const item = new data.DicomDict({});
      populateTag(item, "StudyDescription", "ORIGINAL");
      populateTag(dataset, "ReferencedStudySequence", item.dict);
      anonymizer.addElementHandler(
        change(STUDY_DESCRIPTION, (dataset) => {
          dataset[STUDY_DESCRIPTION].Value = ["CUSTOM"];
        }),
      );

      await anonymizeFile();

      expect(JSON.stringify(dataset.dict)).not.toContain("ORIGINAL");
    });

    it("should not leave the original value of another element", async () => {
      populateTag(dataset, "StudyDescription", "ORIGINAL");
      anonymizer.addElementHandler(
        change(PATIENT_AGE, (dataset) => {
          dataset[STUDY_DESCRIPTION].Value = ["CUSTOM"];
        }),
      );

      await anonymizeFile();

      expect(JSON.stringify(dataset.dict)).not.toContain("ORIGINAL");
    });

    // dcmjs writes all of them as an empty sequence or an empty item
    it.each([
      ["a missing value", {}],
      ["null", { Value: null }],
      ["an empty item", { Value: [null] }],
    ])("should be able to set a sequence to %s", async (_, value) => {
      const item = new data.DicomDict({});
      populateTag(item, "StudyDescription", "ORIGINAL");
      populateTag(dataset, "ReferencedStudySequence", item.dict);
      anonymizer.addElementHandler(
        change(lookupTag("InstanceNumber").tag, (dataset) => {
          for (const name of ["ReferencedStudySequence", "RequestAttributesSequence"]) {
            dataset[lookupTag(name).tag] = { vr: "SQ", ...value } as dataSet[string];
          }
        }),
      );

      await anonymizeFile();

      expect(JSON.stringify(dataset.dict)).not.toContain("ORIGINAL");
      dataset = data.DicomMessage.readFile(dataset.write());
      expect(dataset.dict).toHaveProperty(lookupTag("ReferencedStudySequence").tag);
      expect(dataset.dict).toHaveProperty(lookupTag("RequestAttributesSequence").tag);
    });

    it("should keep the raw values of the other elements", async () => {
      populateTag(dataset, "StudyDescription", "ORIGINAL");
      populateTag(dataset, "PatientName", "ORIGINAL^NAME");
      dataset.upsertTag(RESCALE_SLOPE, "DS", ["1.0000"]);
      anonymizer = new Anonymizer({ protectedTags: ["PatientName"] });
      anonymizer.addElementHandler(
        change(STUDY_DESCRIPTION, (dataset) => {
          dataset[STUDY_DESCRIPTION].Value = ["CUSTOM"];
        }),
      );

      await anonymizeFile();

      expect(dataset.dict[RESCALE_SLOPE]._rawValue).toEqual(["1.0000"]);
      expect(dataset.dict[PATIENT_NAME]._rawValue).toBeDefined();
    });
  });

  it("should be able to derive values from the seed", async () => {
    const values: string[] = [];
    for (const seed of ["seed", "seed", "other"]) {
      dataset = loadMinimalInstance();
      populateTag(dataset, "PatientAge", "004D");
      anonymizer = new Anonymizer({ seed });
      anonymizer.addElementHandler(async (dataset, tag) => {
        if (tag !== PATIENT_AGE) {
          return false;
        }
        const [age] = await anonymizer.randomizer.getIntsFromRanges(dataset[tag].Value[0], 1000);
        dataset[tag].Value = [`${String(age).padStart(3, "0")}Y`];
        return true;
      });
      await anonymizer.anonymize(dataset);
      values.push(dataset.dict[PATIENT_AGE].Value[0]);
    }

    expect(values[0]).toMatch(/^\d{3}Y$/);
    expect(values[1]).toEqual(values[0]);
    expect(values[2]).not.toEqual(values[0]);
  });
});
