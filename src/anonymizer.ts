// Ships the types of dcmjs with the types of this package, dcmjs has none itself
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="../types/dcm.d.ts" preserve="true" />
import { data, dataSet } from "dcmjs";
import AddressAnonymizer from "./addressanonymizer";
import BirthDateAnonymizer from "./birthdateanonymizer";
import DateTimeAnonymizer from "./datetimeanonymizer";
import FixedValueAnonymizer from "./fixedvalueanonymizer";
import IDAnonymizer from "./idanonymizer";
import InstitutionAnonymizer from "./institutionanonymizer";
import { addMarkers } from "./markers";
import PNAnonymizer from "./pnanonymizer";
import PrivatTagAnonymizer from "./privatetaganonymizer";
import Randomizer from "./randomizer";
import UIAnonymizer from "./uianonymizer";
import UnwantedElementStripper from "./unwantedelements";
import { getDateOffsetHours } from "./utils";
import ValueKeeper from "./valuekeeper";

type ElementHandler = (dataset: dataSet, tag: string) => boolean | Promise<boolean>;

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
  private randomizer: Randomizer;
  private addressAnonymizer: AddressAnonymizer;
  private elementHandlers: ElementHandler[];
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
        "00100033", //"PatientBirthDateInAlternativeCalendar",
        "00100034", //"PatientDeathDateInAlternativeCalendar",
        "001021F0", //"PatientReligiousPreference",
        "00102155", //"PatientTelecomInformation",
        "00102154", //"PatientTelephoneNumbers",
        "00101100", //"ReferencedPatientPhotoSequence",
        "00102299", //"ResponsibleOrganization"
        "00080051", //"IssuerOfAccessionNumberSequence",
        "00100024", //"IssuerOfPatientIDQualifiersSequence",
        "00380011", //"IssuerOfAdmissionID", Retired
        "00380014", //"IssuerOfAdmissionIDSequence",
        "00380061", //"IssuerOfServiceEpisodeID", Retired
        "00380064", //"IssuerOfServiceEpisodeIDSequence",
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
    const removePrivateTags = this._options.anonymizePrivateTags ?? true;
    const privateTagHandler = new PrivatTagAnonymizer(removePrivateTags).anonymize;
    this.elementHandlers.unshift(privateTagHandler);
    this.keepingHandlers.add(privateTagHandler);

    let keepsDates = !removePrivateTags;

    if (this._options.protectedTags) {
      const valueKeeper = new ValueKeeper(this._options.protectedTags);
      const protectedTagHandler = valueKeeper.keep;
      keepsDates ||= valueKeeper.keepsDates();
      this.elementHandlers.unshift(protectedTagHandler);
      this.keepingHandlers.add(protectedTagHandler);
    }

    // The common offset keeps the age correct, but it could be calculated from dates that are kept
    if (keepsDates) {
      this.elementHandlers.push(new BirthDateAnonymizer(this.randomizer).anonymize);
    }

    await this.elementHandlers.push(new DateTimeAnonymizer(this.dateOffsetHours).anonymize);
  }
  async setOffset() {
    this.dateOffsetHours = await getDateOffsetHours(this.randomizer, "dateOffset");
  }

  async anonymize(dcmDict: data.DicomDict) {
    await this.initPromise;
    await this.walk(dcmDict.meta, this.elementHandlers);
    await this.walk(dcmDict.dict, this.elementHandlers);
    addMarkers(dcmDict);
  }

  async walk(dataset: dataSet, handler: ElementHandler[]) {
    const tagList = Object.keys(dataset);

    for (const tag of tagList) {
      const element = dataset[tag];
      await this.anonymizeElement(dataset, tag, handler);

      // If the element is a sequence, recursively walk through its items
      if (tag in dataset && element.vr == "SQ") {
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
    }
  }
}
