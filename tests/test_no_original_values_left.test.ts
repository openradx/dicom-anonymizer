import { data } from "dcmjs";
import { beforeEach, describe, expect, it } from "vitest";
import Anonymizer from "../src/anonymizer";
import { loadMinimalInstance, lookupTag, populateTag } from "./data_for_tests";

const ISSUER_FIELDS = [
  "IssuerOfAccessionNumberSequence",
  "IssuerOfPatientIDQualifiersSequence",
  "RETIRED_IssuerOfAdmissionID",
  "IssuerOfAdmissionIDSequence",
  "RETIRED_IssuerOfServiceEpisodeID",
  "IssuerOfServiceEpisodeIDSequence",
];

// Elements that were read from a file also carry the original value in _rawValue
function readFromFile(dataset: data.DicomDict): data.DicomDict {
  return data.DicomMessage.readFile(dataset.write());
}

describe("original values", () => {
  let dataset: data.DicomDict;

  beforeEach(() => {
    dataset = loadMinimalInstance();
  });

  it("should replace admission and service episode IDs", async () => {
    populateTag(dataset, "AdmissionID", "ADMISSION1");
    populateTag(dataset, "ServiceEpisodeID", "EPISODE1");

    await new Anonymizer().anonymize(dataset);

    for (const name of ["AdmissionID", "ServiceEpisodeID"]) {
      expect(dataset.dict[lookupTag(name).tag].Value[0], name).toMatch(/^[A-Z0-9]{12}$/);
    }
  });

  function populateIssuers() {
    const item = new data.DicomDict({});
    populateTag(item, "UniversalEntityID", "HOSPITAL");
    for (const name of ISSUER_FIELDS) {
      populateTag(dataset, name, ...(name.endsWith("Sequence") ? [item.dict] : ["HOSPITAL"]));
    }
  }

  it("should remove the issuers of IDs", async () => {
    populateIssuers();

    await new Anonymizer().anonymize(dataset);

    for (const name of ISSUER_FIELDS) {
      expect(dataset.dict, name).not.toHaveProperty(lookupTag(name).tag);
    }
  });

  it("should keep protected issuers of IDs", async () => {
    populateIssuers();

    await new Anonymizer({
      protectedTags: ISSUER_FIELDS.map((name) => lookupTag(name).tag),
    }).anonymize(dataset);

    for (const name of ISSUER_FIELDS) {
      expect(dataset.dict, name).toHaveProperty(lookupTag(name).tag);
    }
  });

  it("should not keep original values next to the anonymized ones", async () => {
    populateTag(dataset, "IssuerOfPatientID", "HOSPITAL");
    populateTag(dataset, "PatientAddress", "10 TEST STREET");
    const item = new data.DicomDict({});
    populateTag(item, "PatientID", "OTHER1001");
    populateTag(dataset, "OtherPatientIDsSequence", item.dict);
    dataset = readFromFile(dataset);

    const originals = [
      "Apple^Annie", // PatientName
      "19450427", // PatientBirthDate
      "182823", // StudyTime, changed together with StudyDate
      "20200705182848.235000", // AcquisitionDateTime
      "0062115936", // AccessionNumber
      "Thoraxklinik", // InstitutionName
      "HOSPITAL",
      "10 TEST STREET",
      "OTHER1001",
      "1.2.840.113845.11.1000000001951524609.20200705182951.2689481", // StudyInstanceUID
      "1.3.12.2.1107.5.1.4.66002.30000020070513455668000000610", // SOPInstanceUID, also in meta
    ];
    const before = JSON.stringify([dataset.meta, dataset.dict]);
    await new Anonymizer({ seed: "seed" }).anonymize(dataset);
    const after = JSON.stringify([dataset.meta, dataset.dict]);

    for (const original of originals) {
      expect(before).toContain(original);
      expect(after).not.toContain(original);
    }
  });

  it("should keep the raw value of unchanged elements", async () => {
    // dcmjs uses the raw value to write numbers exactly as they were read
    dataset = readFromFile(dataset);
    const rescaleSlope = lookupTag("RescaleSlope").tag;
    const patientID = lookupTag("PatientID").tag;
    const rawSlope = dataset.dict[rescaleSlope]._rawValue;
    const rawPatientID = dataset.dict[patientID]._rawValue;
    expect(rawSlope).toBeDefined();
    expect(rawPatientID).toBeDefined();

    await new Anonymizer({ protectedTags: ["PatientID"] }).anonymize(dataset);

    expect(dataset.dict[rescaleSlope]._rawValue).toEqual(rawSlope);
    expect(dataset.dict[patientID]._rawValue).toEqual(rawPatientID);
  });
});
