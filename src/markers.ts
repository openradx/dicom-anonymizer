import { data } from "dcmjs";

export const ANONYMIZER_NAME = "DICOM_ANONYMIZER";

const DEIDENTIFICATION_METHOD = "00120063";
const PATIENT_IDENTITY_REMOVED = "00120062";
const BURNED_IN_ANNOTATION = "00280301";

/**
 * Records in the dataset that it was anonymized.
 *
 * The patient identity only counts as removed if the image is known to have no
 * identifying text burned into the pixel data, which is not checked or changed.
 */
export function addMarkers(dcmDict: data.DicomDict) {
  const methods: string[] = [...(dcmDict.dict[DEIDENTIFICATION_METHOD]?.Value ?? [])].filter(
    Boolean,
  );
  if (!methods.includes(ANONYMIZER_NAME)) {
    dcmDict.upsertTag(DEIDENTIFICATION_METHOD, "LO", [...methods, ANONYMIZER_NAME]);
  }

  if (dcmDict.dict[BURNED_IN_ANNOTATION]?.Value?.[0] == "NO") {
    dcmDict.upsertTag(PATIENT_IDENTITY_REMOVED, "CS", ["YES"]);
  }
}
