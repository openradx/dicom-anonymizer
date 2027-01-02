// Ships the types of dcmjs with the types of this package, dcmjs has none itself
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="../types/dcm.d.ts" preserve="true" />
import { data, dataSet } from "dcmjs";
import AddressAnonymizer from "./addressanonymizer";
import DateTimeAnonymizer from "./datetimeanonymizer";
import FixedValueAnonymizer from "./fixedvalueanonymizer";
import IDAnonymizer from "./idanonymizer";
import InstitutionAnonymizer from "./institutionanonymizer";
import { addMarkers } from "./markers";
import PNAnonymizer from "./pnanonymizer";
import PrivatTagAnonymizer from "./privatetaganonymizer";
// This import is part of the published types, where some module resolutions need the extension
import Randomizer from "./randomizer.js";
import { deleteOutdatedRawValues } from "./rawvalues";
import UIAnonymizer from "./uianonymizer";
import UnwantedElementStripper from "./unwantedelements";
import ValueKeeper from "./valuekeeper";

/**
 * Anonymizes the element with the given tag, for example "00100010", by changing the dataset.
 * Returns true if no other handler should see the element.
 */
export type ElementHandler = (dataset: dataSet, tag: string) => boolean | Promise<boolean>;

interface AnonymizerOptions {
  protectedTags?: string[];
  anonymizePrivateTags?: boolean;
  idPrefix?: string;
  idSuffix?: string;
  seed?: string;
}

const defaultOptions: AnonymizerOptions = {
  protectedTags: [],
  anonymizePrivateTags: true,
  idPrefix: undefined,
  idSuffix: undefined,
  seed: undefined,
};

export default class Anonymizer {
  /**
    The main class responsible for anonymizing dcmjs datasets.
    New instances will anonymize instances differently, so when
    anonymizing instances from the same series, study, or patient,
    reuse an Anonymizer.
    
  */

  private dateOffsetHours = 0;
  /** The source of all pseudonyms, for use in custom element handlers */
  readonly randomizer: Randomizer;
  private addressAnonymizer: AddressAnonymizer;
  private elementHandlers: ElementHandler[];
  private customHandlers: ElementHandler[] = [];
  // Handlers that leave the element as it is when they handle it
  private keepingHandlers = new Set<ElementHandler>();
  private _options: AnonymizerOptions;
  private initPromise: Promise<void>;

  constructor(options?: AnonymizerOptions) {
    this._options = Object.assign({}, defaultOptions, options ?? {});
    this.elementHandlers = [];
    this.randomizer = new Randomizer(this._options.seed);
    this.addressAnonymizer = new AddressAnonymizer(this.randomizer);
    this.initPromise = this._create();
  }

  private async _create() {
    await this.setOffset();

    this.elementHandlers = [
      new UnwantedElementStripper([
        "00101081", //"BranchOfService",
        "00102180", //"Occupation",
        "00101090", //"MedicalRecordLocator",
        "00101080", //"MilitaryRank",
        "00100050", //"PatientInsurancePlanCodeSequence",
        "001021F0", //"PatientReligiousPreference",
        "00102155", //"PatientTelecomInformation",
        "00102154", //"PatientTelephoneNumbers",
        "00101100", //"ReferencedPatientPhotoSequence",
        "00102299", //"ResponsibleOrganization"
      ]).anonymize,
      new UIAnonymizer(this.randomizer).anonymize,
      new PNAnonymizer(this.randomizer).anonymize,
      new IDAnonymizer(
        this.randomizer,
        [
          "00080050", //"AccessionNumber",
          "00380010", //"AdmissionID",
          "00101000", //"OtherPatientIDs",
          "00402017", //"FillerOrderNumberImagingServiceRequest",
          "00402007", //"FillerOrderNumberImagingServiceRequestRetired", Retired
          "00401007", //"FillerOrderNumberProcedure", Retired
          "00100020", //"PatientID",
          "00400253", //"PerformedProcedureStepID",
          "00402016", //"PlacerOrderNumberImagingServiceRequest",
          "00402006", //"PlacerOrderNumberImagingServiceRequestRetired", Retired
          "00401006", //"PlacerOrderNumberProcedure", Retired
          "00401001", //"RequestedProcedureID",
          "00400009", //"ScheduledProcedureStepID",
          "00380060", //"ServiceEpisodeID",
          "00081010", //"StationName",
          "00200010", //"StudyID"
        ],
        this._options.idPrefix,
        this._options.idSuffix,
      ).anonymize,
      this.addressAnonymizer.anonymize,
      new InstitutionAnonymizer(this.addressAnonymizer).anonymize,
      new FixedValueAnonymizer("00321033", "").anonymize, // RequestingService
      new FixedValueAnonymizer("00380300", "").anonymize, // CurrentPatientLocation
    ];

    // Always add PrivateTagAnonymizer at the beginning to handle private tags first
    // If anonymizePrivateTags is true, it will delete them; if false, it will skip processing them
    const privateTagHandler = new PrivatTagAnonymizer(this._options.anonymizePrivateTags ?? true)
      .anonymize;
    this.elementHandlers.unshift(privateTagHandler);
    this.keepingHandlers.add(privateTagHandler);

    if (this._options.protectedTags) {
      const protectedTagHandler = new ValueKeeper(this._options.protectedTags).keep;
      this.elementHandlers.unshift(protectedTagHandler);
      this.keepingHandlers.add(protectedTagHandler);
    }

    await this.elementHandlers.push(new DateTimeAnonymizer(this.dateOffsetHours).anonymize);
  }
  async setOffset() {
    const res = await this.randomizer.toInt("dateOffset");
    const minimumOffsetHours: number = 62 * 24;
    const maximumOffsetHours: number = 730 * 24;

    this.dateOffsetHours = Number(
      -(
        (res % (BigInt(maximumOffsetHours) - BigInt(minimumOffsetHours))) +
        BigInt(minimumOffsetHours)
      ),
    );
  }

  /**
   * Adds a handler that is called for every element, also in sequence items, before the handlers
   * added earlier, the protected tags and the built-in handlers.
   */
  addElementHandler(handler: ElementHandler) {
    this.customHandlers.unshift(handler);
  }

  async anonymize(dcmDict: data.DicomDict) {
    await this.initPromise;
    const handlers = [...this.customHandlers, ...this.elementHandlers];
    await this.walk(dcmDict.meta, handlers);
    await this.walk(dcmDict.dict, handlers);
    // Custom handlers can change any element, also without returning true
    if (this.customHandlers.length > 0) {
      deleteOutdatedRawValues(dcmDict.meta);
      deleteOutdatedRawValues(dcmDict.dict);
    }
    addMarkers(dcmDict);
  }

  async walk(dataset: dataSet, handler: ElementHandler[]) {
    const tagList = Object.keys(dataset);

    for (const tag of tagList) {
      // A handler can remove another element than its own
      if (!(tag in dataset)) {
        continue;
      }
      await this.anonymizeElement(dataset, tag, handler);

      // If the element is a sequence, recursively walk through its items
      const element = dataset[tag];
      if (element?.vr == "SQ") {
        for (const item of element.Value) {
          await this.walk(item, handler);
        }
      }
    }
  }

  async anonymizeElement(dataset: dataSet, tag: string, handler: ElementHandler[]) {
    // Perform operations on the element

    for (const callback of handler) {
      const result = await callback(dataset, tag);

      if (result) {
        // dcmjs keeps the value read from the file next to the new one
        if (tag in dataset && !this.keepingHandlers.has(callback)) {
          delete dataset[tag]._rawValue;
        }
        return;
      }
      if (!(tag in dataset)) {
        return;
      }
    }
  }
}
