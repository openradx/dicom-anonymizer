import { data } from "dcmjs";
import { beforeEach, describe, expect, it } from "vitest";
import Anonymizer from "../src/anonymizer";
import { loadMinimalInstance, lookupTag, populateTag } from "./data_for_tests";

const HOUR = 60;

// This library follows https://github.com/blairconrad/dicognito
describe("dicognito behavior", () => {
  let dataset: data.DicomDict;

  beforeEach(() => {
    dataset = loadMinimalInstance();
  });

  function values(name: string): string[] {
    return [...dataset.dict[lookupTag(name).tag].Value];
  }

  function minutes(datetime: string): number {
    const part = (start: number, end: number) => Number(datetime.slice(start, end));
    return Date.UTC(part(0, 4), part(4, 6) - 1, part(6, 8), part(8, 10), part(10, 12)) / 60000;
  }

  describe("dates and times", () => {
    it("should shift all dates and times by the same number of whole hours", async () => {
      const originals = [
        ["Study", "20200615", "101000"],
        ["Series", "20200615", "103000"],
        ["Acquisition", "20200615", "235959.123"],
        ["Content", "20200616", "0001"],
        // Around the changes between standard and daylight saving time
        ["InstanceCreation", "20200329", "023000"],
        ["PatientBirth", "19801026", "013000"],
      ];
      const shiftsOfDay = new Set<number>();

      for (let seed = 0; seed < 100; seed++) {
        dataset = loadMinimalInstance();
        for (const [name, date, time] of originals) {
          populateTag(dataset, `${name}Date`, date);
          populateTag(dataset, `${name}Time`, time);
        }
        populateTag(dataset, "AcquisitionDateTime", "20200615101000");
        await new Anonymizer({ seed: `${seed}` }).anonymize(dataset);

        const shifts = originals.map(([name, date, time]) => {
          const newTime = values(`${name}Time`)[0];
          expect(newTime.slice(2)).toEqual(time.slice(2));
          return minutes(values(`${name}Date`)[0] + newTime) - minutes(date + time);
        });
        shifts.push(minutes(values("AcquisitionDateTime")[0]) - minutes("20200615101000"));

        expect(new Set(shifts).size, `shifts ${shifts}`).toBe(1);
        expect(shifts[0] % HOUR).toBeCloseTo(0);
        expect(shifts[0]).toBeLessThanOrEqual(-62 * 24 * HOUR);
        expect(shifts[0]).toBeGreaterThan(-730 * 24 * HOUR);
        shiftsOfDay.add((-shifts[0] / HOUR) % 24);
      }

      expect(shiftsOfDay.size).toBeGreaterThan(20);
    });

    it("should keep the UTC offset of a datetime", async () => {
      const originals = ["20200615101500.123456", "2020061510", "20200615", "202006"];
      const offsets = ["", "+0100", "-0930"];
      populateTag(
        dataset,
        "AcquisitionDateTime",
        ...originals.flatMap((original) => offsets.map((offset) => original + offset)),
      );

      await new Anonymizer({ seed: "seed" }).anonymize(dataset);

      const results = values("AcquisitionDateTime");
      originals.forEach((original, i) => {
        const [plain, plus, minus] = results.slice(i * 3, i * 3 + 3);
        expect(plain).toMatch(/^[\d.]+$/);
        expect(plain).toHaveLength(original.length);
        expect(plus).toEqual(`${plain}+0100`);
        expect(minus).toEqual(`${plain}-0930`);
      });
    });

    it.each(["20200615101500.123456", "202006151015", "2020061510", "20200615", "202006", "2020"])(
      "should shift %s with a UTC offset like without one after reading a file",
      async (original) => {
        async function anonymizeFile(value: string): Promise<string> {
          populateTag(dataset, "AcquisitionDateTime", value);
          // Values with an odd length are padded with a space in a file
          dataset = data.DicomMessage.readFile(dataset.write());
          await new Anonymizer({ seed: "seed" }).anonymize(dataset);
          dataset = data.DicomMessage.readFile(dataset.write());
          return values("AcquisitionDateTime")[0].trimEnd();
        }

        const plain = await anonymizeFile(original);

        expect(plain).toHaveLength(original.length);
        expect(await anonymizeFile(`${original}+0100`)).toEqual(`${plain}+0100`);
        expect(await anonymizeFile(`${original}-0930`)).toEqual(`${plain}-0930`);
      },
    );

    it("should keep a datetime of only spaces empty", async () => {
      populateTag(dataset, "AcquisitionDateTime", "  ");

      await new Anonymizer().anonymize(dataset);

      expect(values("AcquisitionDateTime")).toEqual([""]);
    });

    it("should shift a year or a month from its beginning", async () => {
      populateTag(dataset, "AcquisitionDateTime", "2020", "202001", "20200101");

      await new Anonymizer({ seed: "seed" }).anonymize(dataset);

      const [year, month, day] = values("AcquisitionDateTime");
      expect(year).toEqual(day.slice(0, 4));
      expect(month).toEqual(day.slice(0, 6));
    });

    it("should accept the ACR-NEMA formats", async () => {
      populateTag(dataset, "StudyDate", "2020.06.15");
      populateTag(dataset, "StudyTime", "10:15:30.5");
      populateTag(dataset, "SeriesDate", "20200615");
      populateTag(dataset, "SeriesTime", "101530.5");

      await new Anonymizer({ seed: "seed" }).anonymize(dataset);

      expect(values("StudyDate")).toEqual(values("SeriesDate"));
      expect(values("StudyTime")).toEqual(values("SeriesTime"));
    });

    it("should leave an empty time empty", async () => {
      populateTag(dataset, "StudyDate", "20200615");
      dataset.dict[lookupTag("StudyTime").tag].Value = [];

      await new Anonymizer().anonymize(dataset);

      expect(values("StudyTime")).toEqual([]);
    });
  });

  describe("names", () => {
    it("should not invent a name for an empty element", async () => {
      dataset.dict[lookupTag("PatientName").tag].Value = [];

      await new Anonymizer().anonymize(dataset);

      expect(values("PatientName")).toEqual([]);
    });

    it("should not invent a name for an empty value", async () => {
      populateTag(dataset, "OtherPatientNames", "", "Doe^John");

      await new Anonymizer().anonymize(dataset);

      const names = dataset.dict[lookupTag("OtherPatientNames").tag].Value;
      expect(names[0].Alphabetic).toEqual("");
      expect(names[1].Alphabetic).toMatch(/^[^^]+\^[^^]+\^[^^]+$/);
      expect(names[1].Alphabetic).not.toContain("Doe");
    });
  });

  it("should replace retired order numbers", async () => {
    const tags = ["00401006", "00401007", "00402006", "00402007"];
    for (const tag of tags) {
      dataset.upsertTag(tag, "SH", ["ORDER1"]);
    }

    await new Anonymizer().anonymize(dataset);

    for (const tag of tags) {
      expect(dataset.dict[tag].Value[0], tag).toMatch(/^[A-Z0-9]{12}$/);
    }
  });

  describe("markers", () => {
    it("should name the anonymizer as deidentification method", async () => {
      await new Anonymizer().anonymize(dataset);

      expect(values("DeidentificationMethod")).toEqual(["DICOM_ANONYMIZER"]);
    });

    it("should add the anonymizer to other deidentification methods once", async () => {
      populateTag(dataset, "DeidentificationMethod", "OTHER");

      await new Anonymizer().anonymize(dataset);
      await new Anonymizer().anonymize(dataset);

      expect(values("DeidentificationMethod")).toEqual(["OTHER", "DICOM_ANONYMIZER"]);
    });

    it("should write the markers to the file", async () => {
      populateTag(dataset, "BurnedInAnnotation", "NO");
      dataset = data.DicomMessage.readFile(dataset.write());

      await new Anonymizer().anonymize(dataset);
      dataset = data.DicomMessage.readFile(dataset.write());

      expect(values("DeidentificationMethod")).toEqual(["DICOM_ANONYMIZER"]);
      expect(values("PatientIdentityRemoved")).toEqual(["YES"]);
    });

    it.each(["YES", undefined])(
      "should not mark the identity as removed if BurnedInAnnotation is %s",
      async (burnedInAnnotation) => {
        if (burnedInAnnotation) {
          populateTag(dataset, "BurnedInAnnotation", burnedInAnnotation);
        }

        await new Anonymizer().anonymize(dataset);

        expect(dataset.dict).not.toHaveProperty(lookupTag("PatientIdentityRemoved").tag);
      },
    );
  });
});
