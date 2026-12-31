import { data } from "dcmjs";
import { beforeEach, describe, expect, it } from "vitest";
import Anonymizer from "../src/anonymizer";
import { loadMinimalInstance, lookupTag } from "./data_for_tests";

const PATIENT_NAME = "00100010";
const OTHER_PATIENT_NAMES = "00101001";

const yamada = {
  Alphabetic: "Yamada^Tarou",
  Ideographic: "山田^太郎",
  Phonetic: "やまだ^たろう",
};

describe("person names with ideographic and phonetic components", () => {
  let anonymizer: Anonymizer;
  let dataset: data.DicomDict;

  beforeEach(() => {
    anonymizer = new Anonymizer({ seed: "seed" });
    dataset = loadMinimalInstance();
    dataset.dict["00080005"].Value = ["ISO_IR 192"];
  });

  async function anonymizeName(name: object): Promise<Record<string, string>> {
    const instance = loadMinimalInstance();
    instance.dict[PATIENT_NAME].Value = [{ ...name }];
    await anonymizer.anonymize(instance);
    return { ...instance.dict[PATIENT_NAME].Value[0] };
  }

  it("should only keep an anonymized alphabetic component", async () => {
    const name = await anonymizeName(yamada);

    expect(Object.keys(name)).toEqual(["Alphabetic"]);
    expect(name.Alphabetic).toMatch(/^[^^]+\^[^^]+\^[^^]+$/);
    expect(name.Alphabetic).not.toContain("Yamada");
  });

  it("should not change the pseudonym because of the other components", async () => {
    expect(await anonymizeName(yamada)).toEqual(
      await anonymizeName({ Alphabetic: yamada.Alphabetic }),
    );
  });

  it("should give different pseudonyms to names without an alphabetic component", async () => {
    const ideographic1 = await anonymizeName({ Ideographic: "山田^太郎" });
    const ideographic2 = await anonymizeName({ Alphabetic: "", Ideographic: "鈴木^花子" });
    const phonetic = await anonymizeName({ Phonetic: "さとう^はなこ" });

    const names = [ideographic1, ideographic2, phonetic];
    for (const name of names) {
      expect(Object.keys(name)).toEqual(["Alphabetic"]);
    }
    expect(new Set(names.map((name) => name.Alphabetic)).size).toBe(3);
  });

  it("should not leave original names in the written file", async () => {
    dataset.dict[PATIENT_NAME].Value = [{ ...yamada }];
    dataset.upsertTag(OTHER_PATIENT_NAMES, "PN", [
      { ...yamada },
      { Alphabetic: "Suzuki^Hanako", Ideographic: "鈴木^花子" },
    ]);
    const item = new data.DicomDict({});
    item.upsertTag(PATIENT_NAME, "PN", [{ ...yamada }]);
    dataset.upsertTag(lookupTag("OtherPatientIDsSequence").tag, "SQ", [item.dict]);

    const originalFile = dataset.write();
    const parsed = data.DicomMessage.readFile(originalFile);
    await anonymizer.anonymize(parsed);
    const anonymizedFile = parsed.write();

    const originals = ["Yamada", "山田", "やまだ", "Suzuki", "鈴木"];
    const originalText = new TextDecoder().decode(originalFile);
    const anonymizedText = new TextDecoder().decode(anonymizedFile);
    for (const original of originals) {
      expect(originalText).toContain(original);
      expect(anonymizedText).not.toContain(original);
    }
    expect(data.DicomMessage.readFile(anonymizedFile).dict[OTHER_PATIENT_NAMES].Value).toHaveLength(
      2,
    );
  });
});
