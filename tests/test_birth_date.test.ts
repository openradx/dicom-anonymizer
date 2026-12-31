import { data } from "dcmjs";
import { describe, expect, it } from "vitest";
import Anonymizer from "../src/anonymizer";
import { loadMinimalInstance, lookupTag, populateTag } from "./data_for_tests";

const DAY = 24 * 60 * 60 * 1000;
const STUDY_DATE = "20200615";
const BIRTH_DATE = "19800101";

type Options = ConstructorParameters<typeof Anonymizer>[0];

describe("birth date", () => {
  async function anonymize(options: Options, birthDate = BIRTH_DATE): Promise<data.DicomDict> {
    const dataset = loadMinimalInstance();
    populateTag(dataset, "StudyDate", STUDY_DATE);
    populateTag(dataset, "InstanceCreationDate", STUDY_DATE);
    populateTag(dataset, "PatientBirthDate", birthDate);
    populateTag(dataset, "PatientBirthTime", "101500");
    await new Anonymizer(options).anonymize(dataset);
    return dataset;
  }

  function value(dataset: data.DicomDict, name: string): string {
    return dataset.dict[lookupTag(name).tag].Value[0];
  }

  function days(date: string): number {
    return Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8)) / DAY;
  }

  function shifts(dataset: data.DicomDict) {
    return {
      birthDate: days(BIRTH_DATE) - days(value(dataset, "PatientBirthDate")),
      otherDates: days(STUDY_DATE) - days(value(dataset, "InstanceCreationDate")),
    };
  }

  it.each<[string, Options]>([
    ["a protected date", { protectedTags: ["StudyDate"] }],
    ["a protected date given as a tag", { protectedTags: ["(0008,0020)"] }],
    ["a protected datetime", { protectedTags: ["AcquisitionDateTime"] }],
    ["a protected private tag", { protectedTags: ["00291002"] }],
    ["private tags that are kept", { anonymizePrivateTags: false }],
  ])("should have an offset of its own with %s", async (_, options) => {
    for (const seed of ["seed-1", "seed-2", "seed-3"]) {
      const { birthDate, otherDates } = shifts(await anonymize({ ...options, seed }));

      expect(Math.abs(birthDate - otherDates)).toBeGreaterThan(1);
    }
  });

  it.each<[string, Options]>([
    ["no options", {}],
    ["a protected element that is no date", { protectedTags: ["PatientID"] }],
  ])("should have the offset of the other dates with %s", async (_, options) => {
    for (const seed of ["seed-1", "seed-2", "seed-3"]) {
      const { birthDate, otherDates } = shifts(await anonymize({ ...options, seed }));

      // The time of day can move one of them to the next day
      expect(Math.abs(birthDate - otherDates)).toBeLessThanOrEqual(1);
    }
  });

  describe("with an offset of its own", () => {
    const options = { protectedTags: ["StudyDate"], seed: "seed" };

    it("should be shifted by 62 to 730 days", async () => {
      for (let i = 0; i < 200; i++) {
        const { birthDate } = shifts(await anonymize({ ...options, seed: `seed-${i}` }));

        expect(birthDate).toBeGreaterThanOrEqual(62);
        expect(birthDate).toBeLessThanOrEqual(730);
      }
    });

    it("should be the same in all studies of a patient", async () => {
      const first = await anonymize(options);
      const second = await anonymize(options);

      expect(value(second, "PatientBirthDate")).toEqual(value(first, "PatientBirthDate"));
      expect(value(second, "PatientBirthTime")).toEqual(value(first, "PatientBirthTime"));
    });

    it("should not depend on the notation", async () => {
      const expected = value(await anonymize(options), "PatientBirthDate");

      expect(value(await anonymize(options, "1980.01.01"), "PatientBirthDate")).toEqual(expected);
    });

    it("should have different offsets for different birth dates", async () => {
      const offsets = new Set<number>();
      for (const birthDate of ["19800101", "19800102", "19551224"]) {
        const dataset = await anonymize(options, birthDate);
        offsets.add(days(birthDate) - days(value(dataset, "PatientBirthDate")));
      }

      expect(offsets.size).toBe(3);
    });

    it("should stay empty if it is empty", async () => {
      expect(value(await anonymize(options, ""), "PatientBirthDate")).toEqual("");
    });

    it("should be shifted in sequence items", async () => {
      const dataset = loadMinimalInstance();
      const item = new data.DicomDict({});
      populateTag(item, "PatientBirthDate", BIRTH_DATE);
      populateTag(item, "PatientBirthTime", "101500");
      populateTag(dataset, "ReferencedStudySequence", item.dict);

      await new Anonymizer(options).anonymize(dataset);

      expect(value(item, "PatientBirthDate")).toEqual(
        value(await anonymize(options), "PatientBirthDate"),
      );
    });

    it("should be kept if it is protected", async () => {
      const dataset = await anonymize({ protectedTags: ["StudyDate", "PatientBirthDate"] });

      expect(value(dataset, "PatientBirthDate")).toEqual(BIRTH_DATE);
    });
  });
});
