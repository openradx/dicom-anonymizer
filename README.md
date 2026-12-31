# <img src="resources/logo.svg" width="40" align="texttop" alt=""> DICOM Anonymizer

## Overview

DICOM Anonymizer is a TypeScript library designed to anonymize DICOM (Digital Imaging and Communications in Medicine) datasets. It provides a robust solution for removing or modifying sensitive patient information while preserving the integrity of medical imaging data.

## Features

- Anonymizes various DICOM elements including patient identifiers, names, dates, and addresses according to the [DICOM Standard](https://dicom.nema.org/medical/dicom/current/output/chtml/part15/chapter_E.html)
- Customizable anonymization rules
- Preserves DICOM data structure and integrity
- Handles complex DICOM elements like sequences
- Applicable in web browsers

## Behavior

The library follows [dicognito](https://github.com/blairconrad/dicognito). Free text such as `StudyDescription` or `ImageComments` and device data such as `DeviceSerialNumber` are not changed, and neither is text that is burned into the images. The pseudonyms differ from those of dicognito, even for the same seed.

Some things are deliberately different:

- Private tags are removed by default.
- Elements that name the issuer of a patient, accession, admission or service episode ID are removed.
- `PatientBirthDateInAlternativeCalendar` and `PatientDeathDateInAlternativeCalendar` are removed.
- If original dates are kept, because `protectedTags` contains a date or a private tag or because private tags are kept, `PatientBirthDate` is shifted by an offset of its own. Otherwise the original birth date could be calculated from the kept dates. An age calculated from the birth date is then up to 2 years off. In all other cases, all dates are shifted by the same offset.
- The name written to `DeidentificationMethod` and `IssuerOfPatientID` is `DICOM_ANONYMIZER`.

## Installation

```bash
npm install @openradx/dicom-anonymizer
```

Up to version 0.3.0 the package was called `dicom-web-anonymizer`.

## Usage

```js
import Anonymizer from "@openradx/dicom-anonymizer";
import { data } from "dcmjs";

const anonymizer = new Anonymizer();

// Read a DICOM file, for example from a file input
const dataset = data.DicomMessage.readFile(await file.arrayBuffer());

await anonymizer.anonymize(dataset);

// The anonymized file as an ArrayBuffer
const anonymized = dataset.write();
```

Without a bundler, load the UMD builds with script tags. They provide the globals `dcmjs` and `Anonymizer`.

```html
<script src="node_modules/dcmjs/dist/dcmjs.js"></script>
<script src="node_modules/@openradx/dicom-anonymizer/dist/dicom-anonymizer.js"></script>
```

## API Reference

### `Anonymizer`

The main class for anonymizing DICOM datasets.

#### Constructor

- `constructor(options?: AnonymizerOptions)`

#### Methods

- `anonymize(dcmDict: data.DicomDict): Promise<void>`
  Anonymizes the given DICOM dataset.

### `Configuration`

Configuration options for the Anonymizer.

- `protectedTags?: string[]`: List of DICOM tags to leave unchanged
- `anonymizePrivateTags?: boolean`: Whether to anonymize (delete) private tags
- `idPrefix?: string`: Prefix for anonymized IDs
- `idSuffix?: string`: Suffix for anonymized IDs
- `seed?: string`: Seed for the random number generator

## Release

1. Set the new version with `npm version <version> --no-git-tag-version` and merge it into `main`.
2. Create a GitHub release with the version as its tag, for example `0.4.0`. The [publish workflow](.github/workflows/publish.yml) then tests the package and publishes it to npm.

The workflow is registered as a [trusted publisher](https://docs.npmjs.com/trusted-publishers) in the settings of the npm package, with the environment `npm` and permission to run `npm publish`.

## License

This project is licensed under the MIT License - see the LICENSE file for details.
