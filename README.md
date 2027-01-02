# <img src="resources/logo.svg" width="40" align="texttop" alt=""> DICOM Anonymizer

## Overview

DICOM Anonymizer is a TypeScript library designed to anonymize DICOM (Digital Imaging and Communications in Medicine) datasets. It provides a robust solution for removing or modifying sensitive patient information while preserving the integrity of medical imaging data.

## Features

- Anonymizes various DICOM elements including patient identifiers, names, dates, and addresses in the same way as [dicognito](#reference-dicognito)
- Customizable anonymization rules
- Preserves DICOM data structure and integrity
- Handles complex DICOM elements like sequences
- Runs in web browsers and in Node.js, with the same results for the same seed

## Reference: dicognito

[dicognito](https://github.com/blairconrad/dicognito) is the reference for this library: it handles the same elements in the same way as dicognito 0.19.1. So data can be pseudonymized by the same rules in Python and in JavaScript. Rules that dicognito does not have belong in the application, which can add them with [`addElementHandler`](#methods).

These things are deliberately different:

- Private tags are removed by default, and `AdmissionID` and `ServiceEpisodeID` are replaced. Both are planned for dicognito 1.0.
- The pseudonyms differ from those of dicognito, even for the same seed.
- The name written to `DeidentificationMethod` and `IssuerOfPatientID` is `DICOM_ANONYMIZER`.

## Limits

Like dicognito, this library does not implement the confidentiality profile of the DICOM standard. Patient data can remain in these places:

- Text that is burned into the images.
- Free text such as `StudyDescription`, `ImageComments` or the content of structured reports.
- Other elements that are not changed, such as `PatientAge`, `DeviceSerialNumber` or `IssuerOfAdmissionID`.

All dates are shifted by the same offset. If `protectedTags` keeps a date, the offset can often be calculated from another date of the same day, and with it the original birth date. In this case, add a handler that removes `PatientBirthDate` or shifts it by an offset of its own.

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

In Node.js, only reading and writing the file is different:

```js
import { readFile, writeFile } from "node:fs/promises";

const dataset = data.DicomMessage.readFile(new Uint8Array(await readFile("image.dcm")).buffer);

await anonymizer.anonymize(dataset);

await writeFile("anonymized.dcm", new Uint8Array(dataset.write()));
```

In a browser without a bundler, load the UMD builds with script tags. They provide the globals `dcmjs` and `Anonymizer`.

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
- `addElementHandler(handler: (dataset, tag) => boolean | Promise<boolean>): void`
  Adds a rule of your own, like `add_element_handler` in dicognito. The handler is called for every element, also in sequence items, before the protected tags and the built-in rules. It returns `true` if no other rule should see the element. The handler added last is called first.

```js
// Remove PatientAge
anonymizer.addElementHandler((dataset, tag) => {
  if (tag !== "00101010") {
    return false;
  }
  delete dataset[tag];
  return true;
});
```

#### Properties

- `randomizer`
  Derives numbers from the seed and a value, for pseudonyms in your own handlers: `await anonymizer.randomizer.toInt(value)` returns a `bigint`, and `await anonymizer.randomizer.getIntsFromRanges(value, 26, 10)` returns one number below each given limit.

### `Configuration`

Configuration options for the Anonymizer.

- `protectedTags?: string[]`: List of DICOM tags to leave unchanged
- `anonymizePrivateTags?: boolean`: Whether to anonymize (delete) private tags
- `idPrefix?: string`: Prefix for anonymized IDs
- `idSuffix?: string`: Suffix for anonymized IDs
- `seed?: string`: Seed for the random number generator

## Release

Create a GitHub release with the new version as its tag, for example `0.4.0`. The [publish workflow](.github/workflows/publish.yml) then tests the package and publishes it to npm with this version. The version in `package.json` is only a placeholder and stays `0.0.0`.

For a prerelease such as `0.5.0-beta.0`, select "Set as a pre-release" in the GitHub release. It is published with the npm tag `beta`, so `npm install` only uses it if asked for.

The workflow is registered as a [trusted publisher](https://docs.npmjs.com/trusted-publishers) in the settings of the npm package, with the environment `npm` and permission to run `npm publish`.

## License

This project is licensed under the MIT License - see the LICENSE file for details.
